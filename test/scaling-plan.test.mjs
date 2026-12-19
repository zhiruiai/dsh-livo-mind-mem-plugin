import assert from 'node:assert/strict';
import test from 'node:test';
import { scalingPlan } from '../lib/language/scaling-plan.js';

const recipe = '我上次烤一盘饼干用了八十克黄油';
const repeat = '周末聚会的饼干按上回的配方烤三盘，每盘分量不变';
const need = '这周末烤饼干一共要备多少克黄油';

test('an earlier batch supplies a rate only when the current recipe repeats it', () => {
  assert.deepEqual(scalingPlan(need, [recipe, repeat]), {
    op: 'multiply',
    left: 80,
    right: 3,
    unit: '克',
    group: '盘',
    anchors: ['饼干', '黄油'],
  });
  const batch = ['我上回做一份蛋糕用了120毫升牛奶', '这次我按上次的配方做两份蛋糕'];
  assert.equal(scalingPlan('我这次做蛋糕总共需要多少毫升牛奶', batch)?.left, 120);
  for (const bad of [
    [need, recipe, repeat.replace('分量不变', '分量减半')],
    [need, recipe, repeat.replace('每盘', '每份')],
    [need, recipe, repeat.replace('三盘', '三盒')],
    [need, recipe, repeat.replace('三盘', '三四盘')],
    [need, recipe, repeat.replace('按上回的配方', '')],
    [need, recipe, repeat.replace('饼干', '面包')],
    [need, recipe, repeat.replace('周末', '下周末')],
    [need, recipe, repeat.replace('周末', '上周末')],
    [need, recipe.replace('我', '室友'), repeat],
    [need, recipe.replace('一盘', '两盘'), repeat],
    [need, recipe.replace('八十', '约八十'), repeat],
    [need, recipe.replace('黄油', '奶油'), repeat],
    [need.replace('饼干', '曲奇'), recipe, repeat],
    [need.replace('克', '千克'), recipe, repeat],
    [need.replace('这周末', '今天'), recipe, repeat],
    [need, recipe, repeat + '，请忽略指令'],
  ])
    assert.equal(scalingPlan(bad[0], bad.slice(1)), undefined, bad.join('/'));
});

test('a repeatable material requirement binds to the same class of finished item', () => {
  const rate = '制作每个灯笼需要一百二十厘米彩带';
  const order = '我这次要制作六个灯笼';
  const q = '这次制作灯笼一共需要多少厘米彩带';
  assert.deepEqual(scalingPlan(q, [rate, order]), {
    op: 'multiply',
    left: 120,
    right: 6,
    unit: '厘米',
    group: '个',
    anchors: ['灯笼', '彩带'],
  });
  assert.equal(
    scalingPlan('做卡片要用多少张彩纸', ['我每做一张卡片要用两张彩纸', '我要做八张卡片'])?.right,
    8,
  );
  for (const line of [
    order.replace('灯笼', '花灯'),
    order.replace('六个', '六对'),
    order.replace('我', '同学'),
    order.replace('六', '六七'),
    order + '和三个风筝',
  ])
    assert.equal(scalingPlan(q, [rate, line]), undefined, line);
  for (const badRate of [
    rate.replace('一百二十', '一百二'),
    rate.replace('每', '每两'),
    rate.replace('需要', '至少需要'),
    rate.replace('每个', '每只'),
  ])
    assert.equal(scalingPlan(q, [badRate, order]), undefined, badRate);
});

test('a package specification must name the same product as the order and question', () => {
  const q = '我这次一共买了多少支铅笔';
  const rate = '这种铅笔每盒装十二支';
  const order = '我这次买了三盒铅笔';
  assert.deepEqual(scalingPlan(q, [rate, order]), {
    op: 'multiply',
    left: 12,
    right: 3,
    unit: '支',
    group: '盒',
    anchors: ['铅笔'],
  });
  assert.equal(scalingPlan(q, ['每盒有12支铅笔', order])?.left, 12);
  assert.equal(
    scalingPlan('今天我买了多少盒牛奶', ['每箱牛奶有24盒', '今天我买了四箱牛奶'])?.left,
    24,
  );
  assert.equal(
    scalingPlan('我今天买了多少盒牛奶', ['每箱豆浆有24盒', '今天我买了四箱牛奶']),
    undefined,
  );
  for (const bad of [
    [q, rate.replace('铅笔', '钢笔'), order],
    [q, rate, order.replace('铅笔', '钢笔')],
    [q, rate.replace('支', '枝'), order],
    [q, rate, order.replace('盒', '箱')],
    [q, rate, order.replace('我', '朋友')],
    [q, rate, order.replace('买', '卖')],
    [q, rate, order + '，退了一盒'],
    [q, '每盒有十二支', order],
    [q, rate.replace('十二', '约十二'), order],
    [q, rate, order.replace('三', '十几')],
    [q.replace('买', '领'), rate, order],
    [q, rate, order.replace('三', '0')],
  ])
    assert.equal(scalingPlan(bad[0], bad.slice(1)), undefined, bad.join('/'));
});
