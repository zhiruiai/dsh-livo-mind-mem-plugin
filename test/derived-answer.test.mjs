import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';
import { calculateEvidence } from '../lib/language/derived-answer.js';

const limit = '我打算把买菜的钱控制在每周三百元以内。';
const cost = '这周买菜钱已经用掉一百八十元了。';
const ask = '按我的预算，这周买菜最多还能花多少钱？';
const records = (...lines) => lines.map((value, at) => ({ value, at }));
const read = (q, ...lines) => calculateEvidence(q, records(...lines));

test('event supplies and material use keep both sources until the answer is delivered', async (t) => {
  for (const [rate, order, text, answer] of [
    [
      '我们研讨会每组要准备四本手册，方便大家查阅。',
      '下次研讨会的分组定好了，总共分六组。',
      '下次研讨会一共要准备几本手册？',
      '24本',
    ],
    [
      '想给书房贴墙纸，买回来的贴纸一共有36张。',
      '今天把书房墙纸贴完了，买的贴纸还剩8张，没丢也没扔。',
      '我给书房贴墙纸一共用了多少张贴纸？',
      '28张',
    ],
  ]) {
    const engine = new MemoryEngine(':memory:');
    t.after(() => engine.close());
    const scope = { role: 'test', speaker: 'me', subject: 'me', audience: ['me'] };
    const put = (value, at) =>
      engine.write({ ...scope, id: String(at), at, text: value, captureEpisodes: 'conversation' });
    put(rate, 1);
    put(order, 2);
    const read = { ...scope, text, at: 3 };
    const { result } = await selectMemory({ engine, read, mind: true, reasoner: false });
    assert.equal(result.reason, 'linked_recall', text);
    assert.deepEqual(
      result.evidence.map((e) => e.text),
      [rate, order],
    );
    const verify = (extra) =>
      verifyLinkedAnswer(engine, { ...read, ...extra }, result.evidence, 'q');
    assert.equal(verify(), answer);
    assert.equal(verify({ audience: ['me', 'guest'] }), null);
    assert.equal(verify({ at: 86_400_003 }), null);
    put('刚才说的数量有误。', 4);
    assert.equal(verify({ at: 5 }), null);
  }
});

test('incompatible scopes, units, partial allocations and losses do not yield totals', () => {
  const rate = '我们培训班每桌要备三支毛笔。';
  const count = '这次培训班总共摆5桌。';
  const ask = '这次培训班一共要备多少支毛笔？';
  assert.equal(read(ask, rate, count)?.answer, '15支');
  for (const [a, b] of [
    [rate.replace('我们', '朋友的'), count],
    [rate.replace('毛笔', '钢笔'), count],
    [rate.replace('要备', '发'), count],
    [rate, count.replace('这次', '下次')],
    [rate, count.replace('培训班', '体验班')],
    [rate, count.replace('桌', '组')],
    [rate, count.replace('5', '约5')],
    [rate, count + '另有一桌不用。'],
    [rate, count + '其中两桌合用。'],
  ])
    assert.equal(read(ask, a, b), undefined);
  assert.equal(read(ask, rate, count, '其中有桌不用准备。'), undefined);
  const stock = '我为展厅铺地毯，买来的方毯共18块。';
  const left = '我把展厅地毯铺完了，买来的方毯剩下四块。';
  const used = '我为展厅铺地毯总共用了几块方毯？';
  assert.equal(read(used, stock, left)?.answer, '14块');
  for (const note of [
    left.replace('展厅', '走廊'),
    left.replace('四块', '四张'),
    left.replace('四块', '二十块'),
    left.replace('方毯', '挂毯'),
    left.replace('我', '朋友'),
    left + '其中坏了两块。',
    left + '送给同事一块。',
    left.replace('铺完', '还没铺完'),
  ])
    assert.equal(read(used, stock, note), undefined);
  assert.equal(read(used, stock, '中间也有损耗。', left), undefined);
  assert.equal(read(used, stock, left, '有些是送人的。'), undefined);
});

test('an incomplete package or correction invalidates the calculation without naming the product', () => {
  const q = '我一共买了多少支铅笔？';
  const order = ['这种铅笔每盒装十二支。', '我买了三盒铅笔。'];
  assert.equal(read(q, ...order, '我明天有空。')?.answer, '36支');
  for (const note of ['其中有盒是空的。', '其中有盒只有６支。', '刚才说的数量有误。'])
    assert.equal(read(q, ...order, note), undefined, note);
  assert.equal(read(ask, limit, cost, '刚才说的金额有误。'), undefined);
  assert.equal(
    read('讲座几点结束？', '讲座在14:00开始。', '讲座持续45分钟。', '刚才说的时间有误。'),
    undefined,
  );
});
test('subtract an explicitly scoped running total from its exact limit', () => {
  const value = read(ask, limit, cost);
  assert.equal(value?.answer, '120元');
  assert.equal(value?.calculation, '300 − 180 = 120');
  assert.deepEqual(value?.evidence, records(limit, cost));
  for (const [q, cap, spent, remaining] of [
    [
      '本月交通费预算还剩多少元？',
      '我每月交通费预算是两千零五十元。',
      '这个月交通费一共花了1050元。',
      '1000元',
    ],
    ['我这周午餐还能花多少元？', '我的每周午餐预算是200元。', '我本周午餐累计花了200元。', '0元'],
    [
      '今天咖啡还可以花多少钱？',
      '我每天咖啡的预算是五十元。',
      '今天咖啡总共花了十五块钱。',
      '35元',
    ],
  ])
    assert.equal(read(q, cap, spent)?.answer, remaining, q);
});
test('never merge periods, budgets, people, approximate counts, refunds or a single expense', () => {
  for (const lines of [
    [limit, cost.replace('这周', '上周')],
    [limit.replace('每周', '每月'), cost],
    [limit, cost.replace('买菜', '通勤')],
    [limit, cost.replace('买菜', '同事买菜')],
    [limit, cost.replace('一百八十', '三百五十')],
    [limit, cost.replace('一百八十', '一百八')],
    [limit, cost.replace('一百八十', '一百八十多')],
    [limit, '这周买菜有一笔花了一百八十元。'],
    [limit, '这周买菜钱已经用掉一百八十美元了。'],
    [limit.replace('我打算', '我朋友打算'), cost],
    [limit, cost, '后来又花了十块。'],
    [limit, cost, '刚才说错了。'],
    [limit, '这笔预算作废了。', cost],
    [limit, cost, '又退给我五元。'],
    [limit, cost, '之后我把预算调到了四百元。'],
    [limit, cost.replace('用掉', '可能用掉')],
    ['举例，' + limit, cost],
  ])
    assert.equal(read(ask, ...lines), undefined, lines.join('/'));
  assert.equal(read(ask.replace('这周', '本月'), limit, cost), undefined);
  assert.equal(read(ask + '顺便帮我付款。', limit, cost), undefined);
});
test('all arithmetic routes re-render verified equations from the same original sources', () => {
  for (const [lines, q, answer] of [
    [[limit, cost], ask, '120元'],
    [
      ['我在社区报了篆刻课，每节课都要上一个半小时。', '周四那节篆刻课改到晚上七点一刻开始了。'],
      '周四的篆刻课几点结束？',
      '20:45',
    ],
    [
      ['我上次烤一盘饼干用了八十克黄油。', '周末聚会的饼干按上回的配方烤三盘，每盘分量不变。'],
      '这周末烤饼干一共要备多少克黄油？',
      '240克',
    ],
  ]) {
    const proof = read(q, ...lines);
    assert.equal(proof?.answer, answer);
    const data = {
      reason: 'linked_recall',
      tentative: true,
      selectedSources: true,
      verifiedLink: { question: q, answer },
      evidence: lines.map((quote, at) => ({ quote, at, id: String(at) })),
    };
    const visible = renderMemoryContext(data, q, 240);
    assert.ok(lines.every((line) => visible.includes(line)));
    assert.ok(visible.includes(proof.calculation));
    assert.equal(renderMemoryContext(data, q, 9), '');
    assert.doesNotMatch(
      renderMemoryContext({ ...data, verifiedLink: { question: q, answer: '9999' } }, q),
      /9999/u,
    );
  }
});
test('a bare weekend order expires at the local Monday boundary even after selection', async (t) => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const owner = { subject: 'a', role: 'main', speaker: 'a', audience: ['a'] };
  const monday = new Date(2026, 2, 16).valueOf();
  const lines = ['每盘饼干需要八十克黄油。', '周末我要烤三盘饼干。'];
  lines.forEach((text, i) =>
    engine.write({
      ...owner,
      text,
      at: monday - 3 + i,
      id: String(i),
      captureEpisodes: 'conversation',
    }),
  );
  const read = { ...owner, at: monday - 1, text: '这周末烤饼干一共要备多少克黄油？' };
  const { result } = await selectMemory({ engine, read, mind: true, reasoner: false });
  assert.equal(verifyLinkedAnswer(engine, read, result.evidence, 'turn'), '240克');
  assert.equal(verifyLinkedAnswer(engine, { ...read, at: monday }, result.evidence, 'turn'), null);
});
test('a long archive permits a private balance, but not expired, changed or hidden inputs', async (t) => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const owner = { subject: 'a', role: 'main', speaker: 'a', audience: ['a'] };
  const start = new Date(2026, 2, 13, 12).valueOf();
  let n = 0;
  const put = (text) => {
    n++;
    engine.write({ ...owner, text, id: 'obs' + n, at: start + n, captureEpisodes: 'conversation' });
  };
  for (let i = 0; i < 75; i++) put('周末的相册翻到了第' + i + '页。');
  put(limit);
  put('我把钥匙放在玄关了。');
  put(cost);
  const req = { ...owner, text: ask, at: start + 1000 };
  const question = async (extra = {}) =>
    (await selectMemory({ engine, read: { ...req, ...extra }, mind: true, reasoner: false }))
      .result;
  const hit = await question();
  assert.equal(hit.reason, 'linked_recall');
  const check = (extra = {}) =>
    verifyLinkedAnswer(engine, { ...req, ...extra }, hit.evidence, 'turn');
  assert.equal(check(), '120元');
  assert.equal(check({ at: start + 7 * 86400000 }), null);
  assert.equal(check({ audience: ['a', 'b'] }), null);
  put('当我说「晚安」时，请先列要点。');
  assert.equal(check(), null);
  assert.notEqual((await question()).reason, 'linked_recall');
});
