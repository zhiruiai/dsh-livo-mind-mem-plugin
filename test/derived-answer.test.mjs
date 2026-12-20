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

test('an explicit finish and duration recover only the matching session start', () => {
  const q = '周四的彩排几点开始？';
  const end = '周四的彩排在下午四点二十结束。';
  const span = '星期四这场彩排持续一个半小时。';
  assert.equal(read(q, end, span)?.calculation, '16:20 − 90分钟 = 14:50');
  assert.equal(read(q, span, end)?.answer, '14:50');
  for (const lines of [
    [end],
    [end, end],
    [end, span.replace('四', '五')],
    [end, span.replace('彩排', '乐队彩排')],
    [end.replace('下午', ''), span],
    [end.replace('下午四点二十', '凌晨一点'), span],
    [end.replace('结束', '开始'), span],
    [end, span, '刚才说错了。'],
  ])
    assert.equal(read(q, ...lines), undefined, lines.join('/'));
});

test('a duration total requires distinct, complementary parts of one named work', () => {
  const q = '纪录片上下集一共多少分钟？';
  const a = '纪录片的上集时长为一小时零五分。';
  const b = '纪录片下集四十五分钟。';
  assert.equal(read(q, a, b)?.answer, '110分钟');
  assert.equal(read(q, b, a)?.answer, '110分钟');
  const split = '我把纪录片剪成了两集，上集四十五分钟。';
  const rest = '下集我剪完，最终保留了半小时。';
  assert.equal(read(q.replace('多少分钟', '多久'), split, rest)?.answer, '1小时15分钟');
  for (const lines of [
    [a, a],
    [a, rest],
    [rest, split],
    [a, b.replace('纪录片', '短纪录片')],
    [a, b.replace('下集', '下部')],
    [a, b.replace('四十五', '大约四十五')],
    [a, b.replace('四十五分钟', '三点十五分')],
    [split, rest.replace('保留', '删去')],
    [split.replace('两集', '三集'), rest],
    [split, '我还剪了一部新片。', rest],
    [split, rest, '片长有误。'],
  ])
    assert.equal(read(q, ...lines), undefined, lines.join('/'));
});

test('a session clock and duration agree in all three directions without crossing midnight', () => {
  const stamp = (n) => new Date(n * 60000).toISOString().slice(11, 16);
  for (const from of [0, 55, 540, 715, 1380]) {
    for (const minutes of [1, 45, 60, 75]) {
      const to = from + minutes;
      const start = '周三的排练' + stamp(from) + '开始。';
      const end = '星期三这场排练' + stamp(to) + '结束。';
      const span = '排练持续' + minutes + '分钟。';
      const q = '周三的排练';
      const expected = (value) => (to < 1440 ? value : undefined);
      assert.equal(read(q + '几点结束？', start, span)?.answer, expected(stamp(to)));
      assert.equal(read(q + '几点开始？', span, end)?.answer, expected(stamp(from)));
      const elapsed = (s) => read(q + '持续了多少分钟？', s, start);
      assert.equal(elapsed(end)?.answer, expected(minutes + '分钟'));
      assert.equal(elapsed(end.replace('三', '五')), undefined);
      assert.equal(elapsed(end.replace('排练', '合唱排练')), undefined);
    }
  }
});

test('event calculations keep both sources until the answer is delivered', async (t) => {
  for (const [rate, order, text, answer, expiresAfterDays] of [
    [
      '我每天用掉0.5升清洁剂。',
      '我还剩8升清洁剂。',
      '我的清洁剂还能用几天？',
      '16天',
      1,
    ],
    [
      '我们研讨会每组要准备四本手册，方便大家查阅。',
      '下次研讨会的分组定好了，总共分六组。',
      '下次研讨会一共要准备几本手册？',
      '24本',
      1,
    ],
    [
      '想给书房贴墙纸，买回来的贴纸一共有36张。',
      '今天把书房墙纸贴完了，买的贴纸还剩8张，没丢也没扔。',
      '我给书房贴墙纸一共用了多少张贴纸？',
      '28张',
      1,
    ],
    [
      '这次读书会我买了四盒书签。',
      '这次买的书签每盒装八枚。',
      '我为这次读书会一共买了多少枚书签？',
      '32枚',
    ],
    [
      '我周五的油画课下午三点半准时开课。',
      '星期五这节油画课一共上五十分钟。',
      '按计划，我周五的油画课几点结束？',
      '16:20',
      7,
    ],
    [
      '周六的烘焙课下课时间是上午11:25。',
      '烘焙课每节课上一小时四十分。',
      '周六的烘焙课几点开课？',
      '09:45',
      7,
    ],
    [
      '周二的舞蹈课下午三点二十五开课。',
      '星期二这节舞蹈课的下课时间是16:45。',
      '周二的舞蹈课一共上了多久？',
      '1小时20分钟',
      7,
    ],
    [
      '我把访谈录音分成了两段，第一段一小时二十分。',
      '第二段时长是五十分钟。',
      '访谈录音第一段和第二段合计多久？',
      '2小时10分钟',
    ],
    [
      '这次班会我替大家先垫了四十五块钱的点心钱。',
      '班会的场地费30元也从我这儿扣了。',
      '点心加上场地费，我这次班会总共垫了多少钱？',
      '75元',
    ],
    [
      '做社团画册花了三十块买纸张，先拿我自己的钱垫的。',
      '社团画册的装订费18元也是我出的。',
      '这本画册我一共垫了多少钱？',
      '48元',
    ],
    [
      '周二我在菜市场买了小番茄，花了十二元。',
      '周二我在菜市场还买了7元的土豆。',
      '周二的番茄和土豆共花了多少钱？',
      '19元',
      7,
    ],
    [
      '我看中的那张泳馆季卡原价是240元。',
      '店员说我办泳馆季卡可以按原价打八折。',
      '我办这张季卡折后要付多少钱？',
      '192元',
    ],
    [
      '这趟去滑雪我们总共四人，约好平摊停车费。',
      '去滑雪那次的停车费最后结算是144元。',
      '去滑雪的停车费每人分摊多少钱？',
      '36元',
    ],
    [
      '周三我在烘焙坊订了一个小面包，花了二十元。',
      '周三我在烘焙坊还买了17元的曲奇。',
      '周三的面包和曲奇共花了多少钱？',
      '37元',
      7,
    ],
    [
      '我为义卖买了五提椰子果汁，每提八罐。',
      '回家前我把这批果汁中的九罐送给了同事，其余都带回了家。',
      '我带回了几罐果汁？',
      '31罐',
    ],
    [
      '去露营我们一共5个人，商量好均摊场地费。',
      '去露营那次的场地费结算是180元。',
      '去露营的场地费每人分摊多少钱？',
      '36元',
    ],
    [
      '我相中的那张健身卡原价是三百元。',
      '店家说我办健身卡可以按原价打七折。',
      '我办这张健身卡折后要付多少钱？',
      '210元',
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
    if (expiresAfterDays) assert.equal(verify({ at: expiresAfterDays * 86_400_000 + 3 }), null);
    put('刚才说的有误。', 4);
    assert.equal(verify({ at: 5 }), null);
    const after = await selectMemory({
      engine,
      read: { ...read, at: 5 },
      mind: true,
      reasoner: false,
    });
    assert.equal(after.result.evidence.length, 0, text);
  }
});

test('a discounted payment needs an exact price and an unconditional rate for this purchase', () => {
  const q = '我买这件外套打折后实付多少元？';
  const a = '我看中的那件外套原价260元。';
  const b = '店员说我买外套可以按原价打8折。';
  assert.equal(read(q, b, a)?.calculation, '260 × 8 ÷ 10 = 208');
  for (const lines of [
    [a.replace('件', '套'), b],
    [a.replace('260', '261'), b],
    [a.replace('260元', '260美元'), b],
    [a.replace('260', '大约260'), b],
    [a, b.replace('外套', '冬季外套')],
    [a.replace('外套', '夏装外套'), b.replace('外套', '冬装外套')],
    [a.replace('外套', '冬季外套'), b.replace('外套', '冬季外套'), '另一件外套定了。'],
    [a, b.replace('我买', '会员买')],
    [a, b.replace('打8折', '打八五折')],
    [a, b.replace('打8折', '打8折起')],
    [a, b.replace('打8折', '最高打8折')],
    ['这件外套还有九折优惠。', a, b],
    [a, b, '这个优惠已经取消。'],
  ]) assert.equal(read(q, ...lines), undefined, lines.join('/'));
});

test('a head count only divides the agreed fee among the entire party', () => {
  const q = '去爬山的包车费每个人该出多少元？';
  const a = '去爬山我们总共六人，说好平摊包车费。';
  const b = '去爬山那次的包车费结算为210元。';
  assert.equal(read(q, b, a)?.calculation, '210 ÷ 6 = 35');
  for (const lines of [
    [a, b.replace('包车费', '停车费')],
    [a, b.replace('爬山', '骑行')],
    [a, b.replace('那次', '上次')],
    [a, b.replace('210元', '211元')],
    [a, b.replace('210元', '210美元')],
    [a.replace('我们', '他们'), b],
    [a.replace('六人', '约六人'), b],
    [a.replace('平摊', '大人平摊'), b],
    [a.replace('平摊', '分摊'), b],
    [a, b, '带队的不用出钱。'],
  ]) assert.equal(read(q, ...lines), undefined, lines.join('/'));
});

test('a weekday shopping total binds two named purchases to one shopper and place', () => {
  const q = '星期五的面包和牛奶一共花了多少元？';
  const a = '星期五我在便利店买了九块钱的牛奶。';
  const b = '星期五我在便利店还买了面包，花了16元。';
  assert.equal(read(q, a, b)?.calculation, '9 + 16 = 25');
  assert.equal(read(q, b, a)?.answer, '25元');
  assert.equal(read(q, a.replace('星期', '周'), b)?.answer, '25元');
  for (const lines of [
    [a, a],
    [a, b.replace('星期五', '星期六')],
    [a, b.replace('便利店', '面包店')],
    [a, b.replace('我', '同事')],
    [a, b.replace('面包', '面包粉')],
    [a, b.replace('16元', '约16元')],
    [a, b.replace('16元', '16美元')],
    [a, b.replace('面包', '面包和蛋糕')],
    ['周五我还买了8元的牛奶。', a, b],
    [a, b, '这笔钱已经退给我了。'],
  ]) assert.equal(read(q, ...lines), undefined, lines.join('/'));
});

test('a pair of paid costs requires distinct items, same event, payer and explicit yuan amounts', () => {
  const q = '门票和车费，我这次春游一共付了多少元？';
  const ticket = '这次春游我付了三十块钱的门票。';
  const travel = '这次春游的车费我付了18元。';
  assert.equal(read(q, travel, ticket)?.calculation, '18 + 30 = 48');
  for (const lines of [
    [ticket],
    [ticket, ticket],
    [ticket, travel.replace('春游', '秋游')],
    [ticket, travel.replace('车费', '餐费')],
    [ticket, travel.replace('这次', '上次')],
    [ticket, travel.replace('我', '室友')],
    [ticket, travel.replace('付了', '还要付')],
    [ticket, travel.replace('18元', '18美元')],
    [ticket, travel.replace('18元', '18.50元')],
    [ticket, '这次春游门票和车费合计48元。'],
    [ticket, travel, '其中一笔已经退了。'],
    [ticket, travel, '更正一下，车费只付了16元。'],
    [ticket, '春游的车费18元也从同事的卡里扣了。'],
  ]) assert.equal(read(q, ...lines), undefined, lines.join('/'));
});

test('a project total rejects another project, a repeated charge, ambiguous currency, and later amendments', () => {
  const q = '这份手册，我总共垫付了多少元？';
  const a = '制作校庆手册花了28元买纸张，用我的钱垫的。';
  const b = '校庆手册的印刷费十七块钱也是我付的。';
  assert.equal(read(q, a, b)?.calculation, '28 + 17 = 45');
  for (const rows of [
    [a, b.replace('校庆', '运动会')],
    [a, b.replace('印刷费', '纸张费')],
    [a, b.replace('印刷费', '纸张采购费')],
    [a.replace('纸张', '彩色纸张'), '校庆手册的纸张采购费28元也是我付的。'],
    [a, '校庆手册的材料购置费28元也是我付的。'],
    [a, b.replace('印刷费', '总费用')],
    [a, b.replace('我付', '同事付')],
    [a.replace('我的钱', '他的钱'), b],
    [a, b.replace('十七块钱', '十七美元')],
    [a.replace('28元', '28.50元'), b],
    [a.replace('纸张', '纸张和印刷'), b],
    [a, b, '那笔费用退给我了。'],
    [a, b, '装订还花了十二块。'],
    [a, b, '说错了。'],
    ['校庆手册的插图我垫了十五元。', a, b],
  ]) assert.equal(read(q, ...rows), undefined, rows.join('/'));
  assert.equal(calculateEvidence(q, records(a,b).map(x=>({...x,at:1}))),undefined);
});

test('only the specified purchase or session can supply both operands', () => {
  const order = '这次校庆我订了三箱果汁。';
  const spec = '这次订的果汁每箱有12瓶。';
  const total = '我给这次校庆总共订了多少瓶果汁？';
  const start = '我周日的书法课上午九点准时开课。';
  const length = '周日这节书法课一共上一个半小时。';
  const end = '按计划，我周日的书法课几点下课？';
  assert.equal(read(total, spec, order)?.answer, '36瓶');
  assert.equal(read(end, length, start)?.answer, '10:30');
  for (const [q, ...lines] of [
    [total, order],
    [total, order.replace('校庆', '聚餐'), spec],
    [total, order.replace('我', '同学'), spec],
    [total, order, spec.replace('这次', '上次')],
    [total, order, spec.replace('订', '领')],
    [total, order, spec.replace('箱', '盒')],
    [total, order, spec, '有箱是空的。'],
    [end, start],
    [end, start.replace('上午', ''), length],
    [end, start, length.replace('周日', '周六')],
    [end, start, length.replace('书法课', '硬笔书法课')],
    [end, start, length, '这节课取消了。'],
  ])
    assert.equal(read(q, ...lines), undefined, lines.join('/'));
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

test('fixed stock and use rates must name the same item and measure', () => {
  const stock = '我还剩18公斤猫粮。';
  const rate = '我每天固定用掉一点五公斤猫粮。';
  const q = '我的猫粮还能用多少天？';
  assert.equal(read(q, stock, rate)?.answer, '12天');
  assert.equal(read(q, rate, stock)?.answer, '12天');
  assert.equal(read('这批画纸够用几周？', '我备了60张画纸。','我每周用15张画纸。')?.answer, '4周');
  for(const rows of [
    [stock, rate.replace('猫粮','狗粮')],
    [stock, rate.replace('公斤','斤')],
    [stock, rate.replace('每天','每周')],
    [stock, rate.replace('固定','最多')],
    [stock, rate.replace('我','室友')],
    [stock.replace('18','17'), rate],
    [stock, rate, '又送了一些给邻居。'],
  ]) assert.equal(read(q, ...rows), undefined);
});

test('a returned balance needs a named batch, a single outflow and complete disposition', () => {
  const q = '我带回了多少袋麦片？';
  const a = '我买了三箱燕麦片，每箱十袋。';
  const b = '后来我把这批麦片里的四袋分给了邻居，剩下的全部带回家。';
  assert.equal(read(q, a, b)?.answer, '26袋');
  for (const alt of [
    b.replace('麦片','面粉'), b.replace('四袋','四箱'), b.replace('四袋','四十袋'),
    b.replace('邻居','邻居又吃了三袋'),b.replace('全部','一半'),b.replace('我把','他把'),
  ]) assert.equal(read(q,a,alt), undefined, alt);
});
