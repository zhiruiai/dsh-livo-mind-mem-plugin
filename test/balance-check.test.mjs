import test from 'node:test';
import assert from 'node:assert/strict';
import { balanceCheck } from '../lib/answer/balance-check.js';

function both(q, base, change, expected) {
  for (const pair of [
    [base, change],
    [change, base],
  ])
    assert.equal(balanceCheck(q, pair), expected, JSON.stringify(pair));
}

test('a named batch uses the exact inner unit for a single completed deduction', () => {
  const q = '这批标签纸现在还剩多少张？';
  const base = '我买了六包标签纸，每包有十二张。';
  const change = '我从这批标签纸里用掉了二十九张。';
  both(q, base, change, '6 × 12 − 29 = 43张');
  both(q, '我有六十张标签纸。', '我已经用了60张标签纸。', '60 − 60 = 0张');
  for (const other of [
    '我用了三张红色标签纸。',
    '我用了三包标签纸。',
    '我把标签纸送给同事了。',
    '我从这批标签纸里用了八十张。',
    '我还没有用掉三张标签纸。',
    '我大概用了三张标签纸。',
    '他说我用了三张标签纸。',
    '我用了三张标签纸，后来又用了两张。',
  ])
    both(q, base, other);
  for (const other of [
    '我买了六包标签纸，每箱十二张。',
    '我买了六包标签纸，每包含十二张相纸。',
    '我买了六包标签纸，每包有十二张，后来退了一包。',
  ])
    both(q, other, change);
  both('这批黄色标签纸剩多少张？', base, change);
  both('这批标签纸还剩多少包？', base, change);
  both('我用了几张标签纸？', base, change);
});

test('a completed addition needs a distinct starting balance and a total question', () => {
  const q = '我现在一共有几瓶气泡水？';
  both(q, '我原来有十三瓶气泡水。', '我后来又买了八瓶气泡水。', '13 + 8 = 21瓶');
  both(
    '气泡水现在一共有多少瓶？',
    '我买了两箱气泡水，每箱装六瓶。',
    '我补买了四瓶气泡水。',
    '2 × 6 + 4 = 16瓶',
  );
  both('我现在还剩几瓶气泡水？', '我有十三瓶气泡水。', '我用了八瓶气泡水。', '13 − 8 = 5瓶');
  both(q, '我有十三瓶气泡水。', '我买了八瓶气泡水。');
  both(q, '我有十三瓶气泡水。', '我又买了八瓶气泡水，订单取消了。');
  both(q, '我有十三瓶气泡水。', '妹妹又买了八瓶气泡水。');
  both('气泡水原来有几瓶？', '我原来有十三瓶气泡水。', '我又买了八瓶气泡水。');
  both('我又买了多少瓶气泡水？', '我原来有十三瓶气泡水。', '我又买了八瓶气泡水。');
});

test('subtract one order-level discount from a price times a matching order count', () => {
  const q = '我买的音乐剧门票一共实付多少元？';
  const price = '我买了三张音乐剧门票，每张八十五元。';
  const discount = '这单音乐剧门票整单立减三十元。';
  both(q, price, discount, '3 × 85 − 30 = 225元');
  both('音乐剧门票我实际付了多少钱？', price, '音乐剧门票这单优惠了20元。', '3 × 85 − 20 = 235元');
  for (const change of [
    '音乐剧门票每张减了十元。',
    '这单音乐剧门票打八折。',
    '这单音乐剧门票减了十元，另加五元服务费。',
    '这单儿童音乐剧门票减了二十元。',
    '这单音乐剧门票可以减二十元。',
    '这单音乐剧门票没有优惠二十元。',
    '这单音乐剧门票优惠了二十元，后来撤销了。',
  ])
    both(q, price, change);
  both(q, '我买了三张音乐剧门票，每张优惠后八十五元。', discount);
  both(q, '我买了三张音乐剧门票，每人八十五元。', discount);
  both('音乐剧门票每张多少钱？', price, discount);
  both('我实际付了多少元？', price, discount);
});

test('the payer and amount after a completed refund must be unambiguous', () => {
  const q = '这次场地费我实际付了多少元？';
  const paid = '我为场地费一共付了二百六十元。';
  const refund = '场地费退给我了四十元。';
  both(q, paid, refund, '260 − 40 = 220元');
  both(
    '我买的运动毛巾实付多少钱？',
    '我买了三条运动毛巾，每条二十元。',
    '这单运动毛巾退给我五元。',
    '3 × 20 − 5 = 55元',
  );
  both(q, '我为场地费付了九十元。', '场地费已退款二十元。', '90 − 20 = 70元');
  for (const other of [
    '场地费预计退给我二十元。',
    '这单场地费优惠了二十元。',
    '餐费退给我了二十元。',
    '场地费退款申请了三十元。',
    '场地费退给小蓝四十元。',
    '场地费退给我了四十元，押金又退给我十元。',
    '场地费退给我四百元。',
  ])
    both(q, paid, other);
  both('场地费退了多少钱？', paid, refund);
  both('我现在还欠多少元场地费？', paid, refund);
  both(q, '小郭为场地费一共付了二百六十元。', refund);
  both(q, '我为场地费一共付了二百六十元，其中含八十元押金。', refund);
});

test('dated or named stocks never borrow another group, date, label or unit', () => {
  const q = '周二我还剩多少枚甲组徽章？';
  const first = '周二我有四十枚甲组徽章。';
  const done = '我周二送出了十五枚甲组徽章。';
  both(q, first, done, '40 − 15 = 25枚');
  both(q, first, '周三我送出了十五枚甲组徽章。');
  both('周一我还剩多少枚甲组徽章？', first, done);
  both(q, first, '周二我送出了十五枚乙组徽章。');
  both(q, first, '周二我送出了十五枚徽章。');
  both(q, first, '周二我送出了十五套甲组徽章。');
  both(q, '我有四十枚甲组徽章。', '我送出了十五枚甲组徽章。');
  both(
    '我上次买的贴纸还剩几张？',
    '上次我买了两包贴纸，每包十六张。',
    '我从那批贴纸里用了五张。',
    '2 × 16 − 5 = 27张',
  );
  both('我上次买的贴纸还剩几张？', '上次我买了两包贴纸，每包十六张。', '我这次用了五张贴纸。');
  assert.equal(balanceCheck(q, [first, done, '周二我还送出了五枚甲组徽章。']), undefined);
});

test('a single adjustment cannot cross dates via a batch reference, nor reinterpret a paid base', () => {
  const name = '周五我有十六张奖状。';
  const q = '周五奖状还剩几张？';
  both(q, name, '周六我从这批奖状里用了六张。');
  both(q, name, '周五我从这批奖状里用了六张。', '16 − 6 = 10张');
  both('奖状还剩几张？', '我有十张奖状。', '我用了五张奖状？');
  both('奖状还剩几张？', '我有十张奖状。', '我用了两三张奖状。');
  both('奖状还剩几张？', '我有十张奖状。', '我用了5.5张奖状。');
  both(
    '我买的香薰蜡烛实付多少元？',
    '我买了三盒香薰蜡烛，每盒装二十元。',
    '这单香薰蜡烛优惠了五元。',
  );
  both('退货运费我实际付了多少元？', '我为退货运费付了二十元。', '这单退货运费优惠了五元。');
});
