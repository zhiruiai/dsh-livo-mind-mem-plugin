import assert from 'node:assert/strict';
import test from 'node:test';
import { renderMemoryContext } from '../lib/answer/presentation.js';
import { quantityBridge, quantityStep } from '../lib/answer/quantity-bridge.js';

test('split only a settled net expense for the exact same event and group', () => {
  const q = '这次野营，退还押金后我们平摊下来每人花了多少元？';
  const paid = '这次野营我们连同押金一共付了381元。';
  const returned = '这次野营的押金是120元，已全额退回。';
  const split = '这次野营的费用由包括我在内的6个人平摊。';
  for (const rows of [
    [paid, returned, split],
    [split, paid, returned],
    [returned, split, paid],
  ]) {
    assert.match(context(q, rows), /\(381 − 120\) ÷ 6 = 43.5元/u);
    assert.doesNotMatch(context(q, rows, 62), / = /u);
  }
  for (const bad of [
    returned.replace('已全额', '将全额'),
    returned.replace('全额', '部分'),
    returned.replace('野营', '野营用品'),
    returned.replace('这次', '上次'),
    returned.replace('120', '420'),
    returned.replace('120', '约120'),
    returned.replace('退回', '退回，扣掉清洁费10元'),
  ])
    assert.doesNotMatch(context(q, [paid, split, bad]), / = /u, bad);
  for (const bad of [
    split.replace('包括', '不包括'),
    split.replace('6', '7'),
    split.replace('6', '0'),
    split.replace('平摊', '按天分摊'),
  ])
    assert.doesNotMatch(context(q, [paid, returned, bad]), / = /u, bad);
  assert.doesNotMatch(context(q, [paid.replace('连同', '不含'), returned, split]), / = /u);
  assert.doesNotMatch(context(q, [paid, returned, split, '这次野营还花了20元。']), / = /u);
  assert.doesNotMatch(
    context(q.replace('退还押金后', '退还押金前'), [paid, returned, split]),
    / = /u,
  );
});

test('reader hints separate shared expenses, net receipts, and rounding up', () => {
  assert.match(quantityStep('几人均摊，每个人多少钱？', ['有两个人。']), /总额÷分摊人数/u);
  assert.match(quantityStep('卖车实际到手多少钱？', ['成交价是三百元。']), /卖方负担/u);
  assert.match(quantityStep('装完至少要多少袋？', ['每袋最多装八颗。']), /余数/u);
  assert.doesNotMatch(quantityStep('每袋至少装多少颗？', ['袋子最多有八个。']), /余数/u);
});

function context(q, lines, budget) {
  const evidence = lines.map((quote, i) => ({
    quote,
    id: 'row-' + i,
    at: i + 1,
    sourceForm: 'whole',
  }));
  return renderMemoryContext({ tentative: true, selectedSources: true, evidence }, q, budget);
}
function check(q, a, b, expected) {
  for (const lines of [
    [a, b],
    [b, a],
  ]) {
    const prompt = context(q, lines);
    if (!expected) {
      assert.doesNotMatch(prompt, / = /u, prompt);
      continue;
    }
    assert(
      lines.every((s) => prompt.includes(s)),
      prompt,
    );
    assert(prompt.includes(expected), prompt);
    assert([...prompt].length <= 240);
  }
}

test('metered rentals charge the base once per item, then only excess hours', () => {
  const question = '我租的自行车一共要付多少钱？';
  const usage = '我租了三辆自行车，每辆租了七小时。';
  const price = '每辆自行车前两小时收费二十元，超出部分每小时五元。';
  check(question, usage, price, '3 × (20 + 5 × 5) = 135元');
  for (const count of [1, 2, 5, 9])
    for (const hours of [1, 2, 3, 12]) {
      check(
        question,
        '我租了' + count + '辆自行车，每辆租了' + hours + '小时。',
        price,
        '= ' + count * (20 + 5 * Math.max(0, hours - 2)) + '元',
      );
    }
  for (const invalid of ['前两小时每小时收费', '前两小时最高收费', '前两小时约收费'])
    check(question, usage, price.replace('前两小时收费', invalid));
  for (const invalid of [
    usage.replace('每辆', '一共'),
    usage.replace('三辆', '两三辆'),
    usage.replace('每辆', '每艘'),
    usage.replace('七小时', '七个半小时'),
    usage.replace('我', '邻居'),
  ])
    check(question, invalid, price);
  check(question, usage, price.replace('自行车', '电动车'));
  check(question, usage, price.replace('。', '，上限三十元。'));
  check(question.replace('一共', '每辆'), usage, price);
});

test('time-based pricing and shortfalls retain their unit even with more records', () => {
  const tariff = [
    '我在车站寄存两个包，十点寄存到下午五点。',
    '柜台每件首三小时十元，超出部分每小时三元。',
  ];
  assert.match(context('两个包一共花了多少钱？', tariff), /每件的使用时长/u);
  const stock = ['野营队里有八名志愿者和两位教练。', '每人一副护目镜，仓库有四副。'];
  assert.match(context('配齐护目镜还缺多少副？', stock), /需求量.*库存/u);
});

test('one repeated promotion can be inverted for a paid count including a partial group', () => {
  const q = '我在纸品店付钱买了多少本画册，不算赠品？';
  const rule = '纸品店画册每买三本送两本。';
  const receipt = '我在纸品店只下了一单，加上赠品，一共拿到十二本画册。';
  check(q, rule, receipt, '12 − 4 = 8本');
  check(q, rule, receipt.replace('十二', '十'), '10 − 4 = 6本');
  check(q, rule, receipt.replace('十二', '两'), '2 − 0 = 2本');
  check(q, rule, receipt.replace('十二', '十三'));
  check(q, rule, receipt.replace('十二', '十四'));
});

test('a different shop, an unknown count of purchases, a cap or another product blocks inversion', () => {
  const q = '我在纸品店付钱买了多少本画册，不算赠品？';
  const rule = '纸品店画册每买三本送两本。';
  const receipt = '我在纸品店只下了一单，加上赠品，一共拿到十二本画册。';
  for (const invalid of [
    '纸品店画册买满三本送两本。',
    '纸品店画册每买三本送两本，最多只送两本。',
    '纸品店画册每买三本送两张。',
    '纸品店画册每买三本送两本手册。',
    '纸品店画册每买三本送两本，赠品也参与累计。',
    '昨天纸品店画册每买三本送两本。',
    '更正，纸品店画册每买三本送两本。',
    '文具店画册每买三本送两本。',
    '纸品店画册每买两三本送两本。',
  ])
    check(q, invalid, receipt);
  for (const invalid of [
    receipt.replace('一单', '两单'),
    receipt.replace('十二', '大概十二'),
    receipt.replace('画册', '画报'),
    receipt.replace('加上', '不含'),
    receipt.replace('纸品店', '书店'),
    receipt.replace('十二', '十二点五'),
    receipt + '但退回了两本。',
  ])
    check(q, rule, invalid);
  check(q.replace('纸品店', '书店'), rule, receipt);
  check('我在纸品店免费拿了多少本画册？', rule, receipt);
  check('我在纸品店一共拿到多少本画册？', rule, receipt);
});

test('an exact proportion can select its own part or the complement of the same population', () => {
  const q = '周三晚上木工课的老学员有多少人？';
  const stock = '周三晚上木工课有四个小组，每组实到六名学员，没人参加两个组。';
  const rate = '周三晚上木工课的学员里，四分之一是新学员。';
  check(q, stock, rate, '4 × 6 × (4 − 1) ÷ 4 = 18人');
  check(q.replace('老', '新'), stock, rate, '4 × 6 × 1 ÷ 4 = 6人');
  check(q, stock, rate.replace('四分之一', '25%'), '4 × 6 × (100 − 25) ÷ 100 = 18人');
  check(
    q,
    '周三晚上木工课一共来了三十人。',
    rate.replace('四分之一', '三分之二'),
    '30 × (3 − 2) ÷ 3 = 10人',
  );
  check(q, stock, rate.replace('四分之一', '百分之五十'), '4 × 6 × (100 − 50) ÷ 100 = 12人');
});

test('a mismatched time, unrelated population or non-integral part never yields an estimate', () => {
  const q = '周三晚上木工课的老学员有多少人？';
  const stock = '周三晚上木工课有四个小组，每组实到六名学员，没人参加两个组。';
  const rate = '周三晚上木工课的学员里，四分之一是新学员。';
  for (const invalid of [
    rate.replace('晚上', '下午'),
    rate.replace('周三', '上周三'),
    rate.replace('周三', '周四'),
    rate.replace('木工课', '木工课甲班'),
    rate.replace('木工课', '摄影课'),
    rate.replace('学员里', '志愿者里'),
    rate.replace('四分之一', '五分之一'),
    rate.replace('四分之一', '三分之四'),
    rate.replace('四分之一', '大概四分之一'),
    rate.replace('四分之一', '三分之一到四分之一'),
    rate + '刚才记错了。',
    rate.replace('。', '？'),
  ])
    check(q, stock, invalid);
  check(q, stock.replace('没人参加两个组', '有人参加两个组'), rate);
  check(q, stock.replace('实到', '最多能容纳'), rate);
  check(q, stock.replace('实到', '计划招收'), rate);
  check(q.replace('木工', '绘画'), stock, rate);
  check(q.replace('周三晚上', '周三下午'), stock, rate);
  check(q.replace('老学员', '老学员里戴眼镜的'), stock, rate);
  assert.doesNotMatch(context(q, [stock, rate, '周三晚上木工课有学员中途离场。']), / = /u);
  assert.doesNotMatch(context(q, [stock, rate], 95), / = /u);
});

test('a proportion can name a group directly without assuming every label has an opposite', () => {
  const count = '周一摄影社一共来了二十五人。';
  const rate = '周一摄影社的成员里，有五分之二是志愿者。';
  check('周一摄影社有多少人是志愿者？', count, rate, '25 × 2 ÷ 5 = 10人');
  check('周一摄影社有多少人是嘉宾？', count, rate);
  check('周一摄影社有多少人是志愿者？', count, rate.replace('摄影社', '摄影社甲班'));
  check(
    '周一摄影社有多少人是志愿者？',
    count.replace('周一', '周一周三'),
    rate.replace('周一', '周一周三'),
  );
});

test('a partial product cannot replace a discount, fraction or conflicting class', () => {
  const q = '周一上午美术组带的蜡笔合起来有多少支？';
  const rate = '周一上午美术组用的每盒蜡笔装十二支。';
  const count = '周一上午我给美术组领了六盒蜡笔。';
  check(q, rate, count, '6盒 × 12支/盒 = 72支');
  for (const wrong of [
    count.replace('周一', '周三'),
    count.replace('上午', '下午'),
    count.replace('美术组', '图书组'),
    count.replace('。', '，其中一半放在家里。'),
    count.replace('。', '，其中有两盒是赠品。'),
    count.replace('。', '，三分之一已经用完。'),
    count.replace('。', '，但刚才说错了。'),
  ])
    check(q, rate, wrong);
  check(q.replace('周一', '上周一'), rate, count);
  check(q.replace('美术组', '演出组'), rate, count);
  check(q.replace('支', '支赠品'), rate, count);
  check('我一共拿到多少支蜡笔？', '每盒蜡笔装八支，买三送一。', '我付钱买了三盒蜡笔。');
  check('我买的蜡笔一共多少支？', '每盒蜡笔装八支，买三送一。', '我买了三盒蜡笔。');
});

test('bare team names are part of the quantity identity, independent of the verb', () => {
  const q = '甲组带的蜡笔一共几支？';
  const rate = '甲组每盒蜡笔装八支。';
  const count = '我给甲组领了六盒蜡笔。';
  check(q, rate, count, '6盒 × 8支/盒 = 48支');
  check(q, rate, '乙组领了六盒蜡笔。');
  check(q, rate.replace('甲', '乙'), '乙组领了六盒蜡笔。');
  check(q.replace('甲', '乙'), rate, count);
  check('我带的蜡笔一共几支？', '每盒蜡笔装八支。', '我并未领过六盒蜡笔。');
});

test('an amount paid is not just the subtotal when the transaction has adjustments', () => {
  const q = '我买的蜡笔实际花了多少元？';
  const rate = '每盒蜡笔是八元。';
  const paid = '我买了六盒蜡笔。';
  check(q, rate, paid, '6盒 × 8元/盒 = 48元');
  for (const line of [
    '我买了六盒蜡笔，付钱时优惠了五元。',
    '我买了六盒蜡笔，整单打八折。',
    '我买了六盒蜡笔，包裹另加五元运费。',
    '我买了六盒蜡笔，另买两袋水彩笔。',
    '我领了六盒蜡笔。',
    '我买了六盒蜡笔，使用了抵用券。',
  ])
    check(q, rate, line);
  for (const other of [
    '每盒蜡笔是八元起。',
    '每盒蜡笔是八元，另收包装费。',
    '每盒蜡笔是八元五角。',
  ]) {
    check(q, other, paid);
  }
  check('我买的蜡笔用券后花了多少元？', rate, paid);
  for (const order of [paid, '我买了六盒蜡笔，付钱时优惠了五元。']) {
    assert(context(q, [order, rate]).includes('避免把中间值当答案'));
  }
});

test('a multiplier must consume one complete normalized numeral, never a range endpoint', () => {
  const q = '我买的蜡笔一共有多少支？';
  const rate = '每盒蜡笔装八支。';
  const paid = '我买了６盒蜡笔。';
  check(q, '每盒蜡笔装８支。', paid, '6盒 × 8支/盒 = 48支');
  for (const raw of [
    '2．5',
    '２.５',
    '6—7',
    '6-7',
    '6~7',
    '六到七',
    '－６',
    '2/3',
    '2 5',
    '6，7',
    '０６',
    '三四',
    '几',
    '两三',
    '２点５',
    '7＋5',
    '三百五',
    '十多',
    '一万零二',
  ]) {
    check(q, rate, '我买了' + raw + '盒蜡笔。');
    check(q, '每盒蜡笔装' + raw + '支。', paid);
  }
  check('我买的果汁一共有多少毫升？', '每瓶果汁是一升。', '我买了三瓶果汁。');
  check('我买的果汁一共有多少升？', '每瓶果汁是一百毫升。', '我买了三瓶果汁。');
  check('这次做饼干要准备多少克糖？', '我每盘饼干要用一百五十克面粉。', '要做四盘饼干。');
});

test('physical rates and stock use the requested unit only after exact subtraction', () => {
  const q = '做完书袋，手里的红绳还剩多少米？';
  const count = '我要做三个书袋。';
  const per = '每个书袋需要0.29米红绳。';
  const stock = '红绳原来有101厘米，只用来做书袋。';
  assert.match(context(q, [count, stock, per]), /1\.01 − 3 × 0\.29 = 0\.14米/u);
  assert.match(context(q.replace('米', '厘米'), [per, count, stock]), /101 − 3 × 29 = 14厘米/u);
  for (const bad of ['0.299米', '0.29克', '0.29米多', '0.29到0.30米', '.29米', '0.00米'])
    assert.doesNotMatch(context(q, [count, stock, per.replace('0.29米', bad)]), / = /u, bad);
  for (const bad of [
    per.replace('红绳', '蓝绳'),
    per.replace('书袋', '布袋'),
    per.replace('需要', '卖出'),
  ])
    assert.doesNotMatch(context(q, [count, stock, bad]), / = /u);
  assert.doesNotMatch(context(q, [count, per, stock.replace('101', '80')]), / = /u);
});

test('whole capacity uses one dimension for the source, deduction, and divisor', () => {
  const q = '我买的樱桃送出一部分后，剩下的最多能装满几盒？';
  const stock = '我买了两公斤樱桃。';
  const used = '我送出了0.999千克樱桃。';
  const per = '我的樱桃盒每盒装满是0.143公斤。';
  assert.match(context(q, [used, per, stock]), /2000 − 999 = 1001克.*7盒.*余0克/u);
  for (const bad of ['0.999升', '0.9999公斤', '2.001千克', '00.1公斤', '0.9克'])
    assert.doesNotMatch(context(q, [stock, per, used.replace('0.999千克', bad)]), / = /u);
  for (const bad of ['0.143升', '0公斤', '一两公斤'])
    assert.doesNotMatch(context(q, [stock, used, per.replace('0.143公斤', bad)]), / = /u);
  assert.doesNotMatch(context(q.replace('送出', '用掉'), [stock, used, per]), / = /u);
  assert.doesNotMatch(context(q, [stock, used.replace('樱桃', '杏子'), per]), / = /u);
});

test('a purchase must belong to this person and be complete, with no second quantity', () => {
  const q = '我买的蜡笔一共有多少支？';
  const rate = '每盒蜡笔装八支。';
  for (const line of [
    '同事买了六盒蜡笔。',
    '我同事买了六盒蜡笔。',
    '小程买了六盒蜡笔。',
    '我替同事买了六盒蜡笔。',
    '我差点买了六盒蜡笔。',
    '我想买六盒蜡笔。',
    '我说过要买六盒蜡笔。',
    '我没有买六盒蜡笔。',
    '我买了六盒蜡笔和三盒粉笔。',
    '我买了六盒蜡笔，还有三支散装。',
    '我买了六盒蜡笔盒。',
    '我买了六盒蜡笔，拆开一看少了一支。',
  ])
    check(q, rate, line);
  check('同事买的蜡笔一共有多少支？', rate, '我买了六盒蜡笔。');
  check(q, '同事的每盒蜡笔装八支。', '我买了六盒蜡笔。');
  check(q, '每盒蜡笔装八支，第一盒只有七支。', '我买了六盒蜡笔。');
  check(q, '每盒蜡笔装八支。', '我用掉了六盒蜡笔。');
});

test('one exact batch fraction can describe the quantity issued or the quantity left', () => {
  const q = '这批奖状还剩多少张？';
  const stock = '这批奖状一共准备了四十五张。';
  const spent = '这批奖状已经发出了三分之一。';
  check(q, stock, spent, '45 × (3 − 1) ÷ 3 = 30张');
  check('这批奖状发出了多少张？', stock, spent, '45 × 1 ÷ 3 = 15张');
  check('这批奖状还剩几张？', stock, '这批奖状已经发出了20%。', '45 × (100 − 20) ÷ 100 = 36张');
  check(q, stock, spent.replace('三分之一', '一半'));
  check(q, stock, spent.replace('奖状', '奖券'));
  check(q, stock, spent.replace('这批', '上批'));
  check(q, stock, spent.replace('发出了', '发出了大概'));
  check(q, stock, spent.replace('发出', '收回'));
  check(q, stock, spent.replace('三分之一', '三分之一，又补印了三张'));
  check(q.replace('张', '套'), stock, spent);
  check('这批奖状我卖了多少张？', stock, spent);
});

test('inverse promotions match exhaustive forward pricing, including unreachable totals', () => {
  for (const threshold of [2, 3, 5, 7]) {
    for (const free of [1, 2, 4]) {
      const paid = new Map();
      for (let n = 1; n <= 22; n++) paid.set(n + Math.floor(n / threshold) * free, n);
      for (let total = 1; total <= 22; total++) {
        const rule = '文具店中性笔每买' + threshold + '支送' + free + '支。';
        const order = '我在文具店下了一单，算上赠品，一共拿到' + total + '支中性笔。';
        const check = quantityBridge('我花钱买了多少支中性笔？', [order, rule]);
        if (paid.has(total)) assert(check?.endsWith(' = ' + paid.get(total) + '支'), check);
        else assert.equal(check, undefined);
      }
    }
  }
});

test('the reader can decline exact amounts when only bounds are known', () => {
  const rows = ['满六十岁的客人可以领银色卡。', '排在门口的客人领取了银色卡，没写出生日期。'];
  const prompt = context('门口的客人具体几岁？', rows);
  assert.match(prompt, /不知道/u);
  assert.match(prompt, /范围|上下限/u);
  assert.doesNotMatch(prompt, / = /u);
  assert(rows.every((s) => prompt.includes(s)));
  const ranked = renderMemoryContext(
    {
      tentative: true,
      selectedSources: true,
      sourceOrder: 'relevance',
      evidence: rows.map((quote, i) => ({ quote, id: String(i), at: i + 1, sourceForm: 'whole' })),
    },
    '上次门口那位客人几岁？',
  );
  assert.match(ranked, /不知道/u);
});

test('comparison hints distinguish a multiple from the requested difference', () => {
  const q = '画廊售出的长幅比短幅多多少张？';
  const lines = ['画廊售出的长幅张数是短幅的五倍。', '画廊售出九张短幅。'];
  const ask = context(q, lines);
  assert.match(ask, /几倍|倍数/u);
  assert.match(ask, /差额|相差/u);
  assert.doesNotMatch(ask, / = /u);
  const price = context('文具一共付了多少元？', ['我买了五本书。', '折后文具和书合计四十元。']);
  assert.match(price, /分项/u);
  assert.doesNotMatch(price, / = /u);
});
