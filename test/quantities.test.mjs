import assert from 'node:assert/strict';
import test from 'node:test';
import { quantityAnswer } from '../lib/language/quantities.js';

const rows = (...texts) => texts.map((value, at) => ({ value, at, id: String(at) }));
const boxes = '我买了两盒水彩笔，每盒有十二支。';
const gift = '后来我把盒里的四支送给了邻居，剩下的全装进了笔袋。';
const stock = '我的笔袋里现在一共有几支水彩笔？';

test('tracks a packed quantity through one gift and an explicit destination', () => {
  const [a, b, q] = rows(boxes, gift, stock);
  assert.deepEqual(quantityAnswer(stock, [q, b, a]), {
    evidence: [a, b],
    answer: '20支',
    calculation: '2×12 − 4 = 20',
  });
  assert.equal(quantityAnswer('我现在还剩几支？', [a, b]).answer, '20支');
  const candy = '我拿了3包糖果，每包8颗糖果。';
  const ask = '我的糖果还剩多少颗？';
  assert.equal(quantityAnswer(ask, rows(candy, '我分给同学十五颗。')).answer, '9颗');
  assert.equal(quantityAnswer(ask, rows(candy, '我送出了24颗糖果。')).answer, '0颗');
});

test('whole packages, individual items, different owners and containers cannot be interchanged', () => {
  for (const evidence of [
    [boxes],
    [gift, boxes],
    [boxes, gift, '又拿走了一支。'],
    [boxes.replace('我', '我朋友'), gift],
    [boxes.replace('每盒', '每箱'), gift],
    [boxes.replace('十二', '十几'), gift],
    [boxes, gift.replace('四支', '四盒')],
    [boxes, gift.replace('四支', '四支铅笔')],
    [boxes, gift.replace('四支', '25支')],
    [boxes, gift.replace('盒里', '其中一盒里').replace('四支', '13支')],
    [boxes, gift.replace('我', '同学')],
    [boxes, gift.replace('笔袋', '抽屉')],
    [boxes, gift.replace('。', '？')],
  ])
    assert.equal(quantityAnswer(stock, rows(...evidence)), undefined, evidence.join('|'));
  for (const q of ['我还剩几盒？', '我还剩几支铅笔？', '邻居还剩几支？', '抽屉里还有几支？']) {
    assert.equal(quantityAnswer(q, rows(boxes, gift)), undefined, q);
  }
});

const prices = '价目表：圆形的每张三块，方形的每张5元。';
const mine = '我自己要了两张圆形的、四张方形的';
const total = '我自己一共要付多少钱？';
test('prices follow each purchased item and measure, excluding a separately paid order', () => {
  const bill = mine + '，同学要了一张圆形的，她自己付钱。';
  const evidence = rows(prices, bill);
  assert.deepEqual(quantityAnswer(total, [...evidence, ...rows(total, total)]), {
    evidence,
    answer: '26元',
    calculation: '2×3 + 4×5 = 26',
  });
  const basket = rows('鲜奶每瓶六元，橙子每斤11元。', '今天我买了3斤橙子和一瓶鲜奶。');
  assert.equal(quantityAnswer('今天我花了多少钱？', basket).answer, '39元');
});

test('ambiguous prices, partial orders and adjustments cannot yield a bill', () => {
  for (const evidence of [
    [prices],
    [mine, prices],
    [prices, mine, '后来还退了一张。'],
    [prices, mine, '最后减了两块。'],
    [prices, mine.replace('我', '我们')],
    [prices, mine.replace('张', '份')],
    [prices, mine + '和两张三角的'],
    [prices, mine + '，同学也要了一张圆形的。'],
    [prices, mine + '，同学要了一张圆形的，我一起付钱。'],
    [prices, mine + '，还要加运费。'],
    [prices, mine + '，打八折。'],
    [prices, '“' + mine + '”'],
    [prices, '别告诉别人，' + mine],
    [prices, mine + '？'],
    [prices.replace('三块', '大约三块'), mine],
    [prices.replace('元', '美元'), mine],
    [prices.replace('方形', '圆形'), mine],
  ])
    assert.equal(quantityAnswer(total, rows(...evidence)), undefined, evidence.join('|'));
  for (const q of ['今天我付了多少钱？', '同学要付多少钱？', '我和同学一共要付多少钱？']) {
    assert.equal(quantityAnswer(q, rows(prices, mine)), undefined, q);
  }
});

test('the same invoice accepts exact Chinese amounts without guessing missing place values', () => {
  const order = '我买了三本画册和两支钢笔。';
  const price = '画册每本一百零五元，钢笔每支二十五元。';
  assert.equal(quantityAnswer(total, rows(price, order))?.answer, '365元');
  for (const token of ['一百五', '一百零', '十几', '一百来', '一两百'])
    assert.equal(quantityAnswer(total, rows(price.replace('一百零五', token), order)), undefined);
});
