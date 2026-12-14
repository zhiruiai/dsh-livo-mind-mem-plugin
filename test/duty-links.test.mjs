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
  const ask = async (changes = {}) => {
    const { result, plan } = await selectMemory({
      engine,
      read: { ...scope, at: 12, text: question, ...changes },
      mind: true,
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
  engine.forget({ ...scope, at: 9, id: 'purge', key: '*' });
  assert.deepEqual((await ask()).result.evidence, []);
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
