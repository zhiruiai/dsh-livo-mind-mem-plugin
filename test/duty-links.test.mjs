import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { responseContext } from '../lib/harness/recall-context.js';
import { directMemoryAnswer } from '../lib/answer/answer-check.js';
import { attributedEvidence } from '../lib/language/attributed-claims.js';

const scope = { speaker: 'a', subject: 'a', audience: ['a'], role: 'team' };
const policy = '借出的相机由当天的领队收回。';
const roster = '春游那天的领队是江舟。';
const question = '春游后相机还给谁？';

test('a scoped duty and a named event roster stay together without an online selector', async (t) => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const add = (at, text) =>
    engine.write({
      ...scope,
      at,
      text,
      id: 'r' + at,
      captureEpisodes: 'conversation',
    });
  const ask = async (changes = {}, mind = true) => {
    const { result, plan } = await selectMemory({
      engine,
      read: { ...scope, at: 12, text: question, ...changes },
      mind,
      reasoner: false,
      provider: 'local',
      model: 'local',
      llm: { async *stream() {} },
    });
    const context = responseContext(result, plan, new Set(), [], question);
    return { result, answer: directMemoryAnswer(question, context) };
  };
  add(1, policy);
  add(2, '秋游那天的领队是柳泉。');
  add(3, '春游那天的向导是叶林。');
  add(4, roster);
  const { result, answer } = await ask();
  assert.deepEqual(
    result.evidence.map((e) => e.id),
    ['r1', 'r4'],
  );
  assert.equal(answer, '江舟');
  for (const changes of [
    { asOf: 3 },
    { audience: ['a', 'b'] },
    { role: 'other' },
    { subject: 'other' },
  ])
    assert.notEqual((await ask(changes)).answer, '江舟');
  add(5, '春游那天的领队换人了。');
  assert.equal((await ask()).result.action, 'clarify');
  assert.equal((await ask({ asOf: 4 })).answer, '江舟');
  add(6, '春游当天的领队是何慧。');
  add(7, '春游当日的领队改由林乔担任。');
  const reassigned = await ask();
  assert.equal(reassigned.answer, '林乔');
  assert.deepEqual(
    reassigned.result.evidence.map(({ id, text }) => [id, text]),
    [
      ['r1', policy],
      ['r7', '春游当日的领队改由林乔担任。'],
    ],
  );
  assert.equal((await ask({ asOf: 4 })).answer, '江舟');
  assert.equal((await ask({ asOf: 5 })).result.action, 'clarify');
  assert.equal((await ask({ asOf: 6 })).answer, '何慧');
  assert.notEqual((await ask({}, false)).answer, '林乔');
  assert.notEqual((await ask({ audience: ['a', 'b'] })).answer, '林乔');
  add(8, '春游当天的领队安排已撤销。');
  assert.equal((await ask()).result.action, 'clarify');
  engine.forget({ ...scope, at: 9, id: 'purge', key: '*' });
  assert.deepEqual((await ask()).result.evidence, []);
});

test('roster changes respect exact event, item and role identities and observation time', () => {
  const q = '画展结束后，画笔应该交给谁？';
  const rule = '画笔由当天的指导老师接收。';
  const old = '画展当天的指导老师是何明。';
  const change = '画展当天的指导老师改为李雯。';
  const vacancy = '画展当天的指导老师不再是何明了。';
  const appointment = '画展那天的指导老师是江瑜。';
  function resolve(...sources) {
    const rows = [[0, rule], [1, old], ...sources].map(([at, value], i) => ({
      value,
      at,
      id: String(i),
    }));
    const forward = attributedEvidence(q, rows);
    const reverse = attributedEvidence(q, rows.reverse());
    assert.equal(forward[0]?.answer, reverse[0]?.answer);
    return forward[0]?.answer;
  }
  assert.equal(
    resolve(
      [2, '儿童画展当天的指导老师改为沈钰。'],
      [3, '画展当天的副指导老师换人了。'],
      [4, '油画笔归还安排已取消。'],
    ),
    '何明',
  );
  assert.equal(resolve([2, vacancy]), undefined);
  assert.equal(resolve([2, vacancy], [3, appointment]), '江瑜');
  assert.equal(resolve([2, '撤回画展当天的指导老师任命。']), undefined);
  assert.equal(resolve([2, '撤回画展当天的指导老师任命。'], [3, appointment]), '江瑜');
  assert.equal(resolve([2, '画展当天的指导老师由何明改为柳青。']), '柳青');
  assert.equal(resolve([2, '更正：画展当天的指导老师是周宁。']), '周宁');
  assert.equal(resolve([3, change], [2, appointment]), '李雯');
  assert.equal(resolve([2, change], [3, appointment]), undefined);
  assert.equal(resolve([2, change], [2, appointment]), undefined);
  assert.equal(resolve([2, vacancy], [2, appointment]), undefined);
  assert.equal(resolve([undefined, change]), undefined);
  for (const restriction of [
    '画笔归还安排已撤销。',
    '取消画笔的归还计划。',
    '画笔不能再交给指导老师。',
    '画笔不再由当天的指导老师接收。',
  ])
    assert.equal(resolve([2, restriction], [3, change]), undefined, restriction);
});

test('never join competing, quoted, conditional or unrelated assignments', () => {
  const answer = (q, ...quotes) =>
    attributedEvidence(
      q,
      quotes.map((value, at) => ({ value, at, id: String(at) })),
    )[0]?.answer;
  assert.equal(
    answer(
      '花展结束后，胸牌应该交给谁？',
      '胸牌由当日的协调员回收。',
      '花展当天的协调员是齐越，主持人是林霖。',
    ),
    '齐越',
  );
  for (const other of [
    '春游那天的领队是安琦。',
    '相机由当天的管理员回收。',
    '春游那天的领队已经不是江舟了。',
    '相机归还安排已取消。',
  ])
    assert.equal(answer(question, policy, roster, other), undefined);
  for (const line of [
    '如果春游那天的领队是江舟。',
    '听说春游那天的领队是江舟。',
    '春游那天的领队是江舟吗？',
    '春游那天的领队是她。',
    '春游那天的领队是江舟或谢宁。',
    '春游那天的领队改为待定。',
    '春游那天的领队改由对方担任。',
    '春游那天的领队改成江舟了吗？',
    '如果春游那天的领队改为江舟。',
    '他说：“春游那天的领队改为江舟。”',
    '春游那天的领队改由江舟担任，但不要告诉别人。',
  ])
    assert.equal(answer(question, policy, line), undefined);
  for (const q of [
    '春游后水下相机还给谁？',
    '春游后相机借给谁？',
    '春游后相机还给谁？请帮忙转交。',
    '假如春游后相机还给谁？',
  ])
    assert.equal(answer(q, policy, roster), undefined);
});

test('the latest valid appointment wins across permutations of retained questions and updates', () => {
  const q = '合唱节结束后，谱架需要交还给谁？';
  const rule = { id: 'rule', at: 1, value: '外借的谱架由当天的领队收回。' };
  const updates = [
    { id: 'first', at: 2, value: '合唱节当天的领队是林茵。' },
    { id: 'asked', at: 3, value: q },
    { id: 'replace', at: 4, value: '合唱节当天的领队改由程菲担任。' },
    { id: 'empty', at: 5, value: '合唱节当天的领队换人了。' },
    { id: 'lookup', at: 6, value: '请问，合唱节当天的领队是哪位？' },
    { id: 'last', at: 7, value: '合唱节当天的领队是夏茗。' },
  ];
  // Simulate different retrieval orders without changing observation times.
  function* orders(remaining) {
    if (!remaining.length) yield [];
    for (const row of remaining) {
      for (const tail of orders(remaining.filter((r) => r !== row))) yield [row, ...tail];
    }
  }
  for (const order of orders(updates)) {
    for (const [asOf, answer, source] of [[3, '林茵', 'first'], [4, '程菲', 'replace'],
      [6, undefined, undefined], [7, '夏茗', 'last']]) {
      const visible = order.filter((r) => r.at <= asOf);
      const matches = attributedEvidence(q, [rule, ...visible]);
      if (source) {
        assert.deepEqual(matches.map((m) => [m.row.id, m.answer]), [['rule', answer], [source, answer]]);
      } else {
        assert.equal(matches.length, 1);
        assert.equal(matches[0].withdrawn, true);
        assert.equal(matches[0].answer, undefined);
      }
    }
  }
});

test('event identity survives changes to the order of the rule, roster and distractor', async () => {
  const examples = [
    ['对讲机', '负责人', '岳宁'],
    ['工具箱', '保管员', '宋雪梅'],
    ['记分牌', '组长', '陈尧'],
    ['画板', '领队', '张华'],
  ];
  for (const event of ['研修', '校运会', '彩排', '志愿服务']) {
    for (const [item, role, owner] of examples) {
      const statements = [
        item + '由当天的' + role + '回收。',
        event + '当天的' + role + '是' + owner + '。',
        '迎新那天的' + role + '是郑勇。',
      ];
      const text = event + '结束后，' + item + '该交给谁？';
      for (const order of [
        [0, 1, 2],
        [2, 1, 0],
        [1, 0, 2],
        [2, 0, 1],
      ]) {
        const engine = new MemoryEngine(':memory:');
        try {
          const write = (id, at, text) =>
            engine.write({ ...scope, id, at, text, captureEpisodes: 'conversation' });
          const query = async () => {
            const { result, plan, states } = await selectMemory({
              engine,
              read: { ...scope, text, at: 20 },
              reasoner: false,
              mind: true,
            });
            const context = responseContext(result, plan, new Set(), states, text);
            return context && directMemoryAnswer(text, context);
          };
          order.forEach((i, at) => write('e' + i, at + 1, statements[i]));
          assert.equal(await query(), owner, text);
          write('change', 5, event + '当天的' + role + '换人了。');
          assert.notEqual(await query(), owner, text);
        } finally {
          engine.close();
        }
      }
    }
  }
});
