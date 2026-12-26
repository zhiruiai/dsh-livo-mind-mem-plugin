import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import {
  measurementGroup,
  selectSources,
  namedSeries,
  sameEvent,
} from '../lib/retrieval/evidence-pair.js';
import { localReading } from '../lib/retrieval/active-recall.js';
import { responseContext } from '../lib/harness/recall-context.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';

const scope = { role: 'desk', subject: 'me', speaker: 'me', audience: ['me'] };
const fabric = [
  '我买的棉布一共八米，先裁了十块，每块四十厘米。',
  '裁好的棉布每块都剪短五厘米，碎布扔了。',
  '剩下的棉布我又剪了六十厘米做桌布。',
];
const question = '剩下的棉布还有多少厘米？';
function read(t, lines, text = question) {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  for (const [at, value] of lines.entries()) {
    const turn = { ...scope, at, text: value, id: String(at) };
    engine.write({ ...turn, captureEpisodes: 'conversation', facts: engine.extractFacts(turn) });
  }
  const read = { ...scope, text, at: 10 };
  return localReading({ engine, read, live: false, revision: engine.revision() }, true)?.resolve();
}

test('split stock and later offcuts stay separate in a complete tentative reading', (t) => {
  const result = read(t, fabric);
  assert.equal(result.tentative, true);
  assert.equal(result.value, null);
  const context = responseContext(result, null, new Set(), [], question);
  const prompt = renderMemoryContext(context, question);
  assert.match(prompt, /统一单位.*不能重复扣除/u);
  assert.ok(fabric.every((s) => prompt.includes(s)));
  assert.equal(renderMemoryContext(context, question, 30), '');
  const juice = read(
    t,
    [
      '我装的果汁一共四升，先分了五瓶，每瓶四百毫升。',
      '装好的果汁每瓶都倒掉五十毫升。',
      '余下的果汁我又取了两百毫升做冰棒。',
    ],
    '余下的果汁还有多少毫升？',
  );
  assert.match(juice.intent, /不能重复扣除/u);
});

test('incomplete, mismatched or reversed allocations give no stock guidance', (t) => {
  for (const lines of [
    fabric.slice(1),
    fabric.toReversed(),
    [fabric[0], fabric[1].replace('每块', '每卷'), fabric[2]],
    [fabric[0], fabric[1].replace('扔了', '放回了'), fabric[2]],
  ])
    assert.equal(read(t, lines)?.intent, undefined);
});

test('a recipient next door is not a second inventory', () => {
  const stock = [
    '开店时我给餐车带了八升荔枝汁。',
    '上午从带来的荔枝汁里倒出六百毫升，留给店员试喝。',
    '后来从待售的荔枝汁里取走四百毫升分给隔壁店员。',
    '剩下的荔枝汁按每杯二百五十毫升装满，正好装完。',
  ];
  const q = '餐车上我总共装了多少满杯荔枝汁用来卖？';
  assert.deepEqual(measurementGroup(q, stock), [0, 1, 2, 3]);
  stock[2] = '隔壁店员从待售的荔枝汁里取走四百毫升分给客人。';
  assert.ok(!measurementGroup(q, stock)?.includes(2));
});

test('a partial refund can adjust one cost without refunding the others', () => {
  const cost = [
    '我们团建租场地付了六百元，租展台另付一百元。',
    '场地退了五十元押金，展台租金没退。',
    '原来说六个人平摊这次团建的两项租金，后来一人没去，其余的人均摊。',
  ];
  const q = '这次团建实际参加的人每人分摊了多少元租金？';
  const pick = (s) => selectSources(q, [cost[0], s, cost[2]], true, 'local');
  assert.deepEqual(pick(cost[1]), [0, 1, 2]);
  for (const prefix of ['如果', '请你', '预计', '假如', '提醒我', '尚未'])
    assert.ok(!pick(prefix + cost[1])?.includes(1), prefix);
});

test('count changes retain the unit price and the original order, never an ambiguous correction', () => {
  const goods = [
    '我下单买了三箱青柠汽水，标价是每箱六十元。',
    '我把青柠汽水的订单调整为两箱，每箱价格不变。',
    '青柠汽水按标价打九折结算，运费十元。',
  ];
  const q = '青柠汽水的订单含运费共付了多少钱？';
  const pick = (lines) =>
    namedSeries(
      q,
      lines.map((value, at) => ({ value, at })),
    );
  assert.deepEqual(
    pick(goods).evidence.map((r) => r.value),
    goods,
  );
  assert.equal(pick(goods).includeSince, 0);
  for (const change of [
    '两瓶，每瓶价格不变',
    '两箱，每箱价格待定',
    '两箱，每箱价格不变，但后来撤回了',
  ])
    assert.equal(
      pick([goods[0], goods[1].replace('两箱，每箱价格不变', change), goods[2]]),
      undefined,
    );
  assert.equal(pick([...goods, '之前那条作废了。']), undefined);
});

test('the copula before a one-character team is not part of a two-character team name', () => {
  assert.ok(sameEvent(['采集队的队长是谁？', '海棠的采集者是鸥队。']));
  assert.ok(!sameEvent(['花卉队的队长是谁？', '水产队的队长叫小安。']));
});
