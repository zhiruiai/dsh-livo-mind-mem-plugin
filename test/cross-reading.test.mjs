import assert from 'node:assert/strict';
import test from 'node:test';
import { renderMemoryContext } from '../lib/answer/presentation.js';
import { readingPath } from '../lib/retrieval/evidence-pair.js';
import { responseContext } from '../lib/harness/plugin.js';
import { directMemoryAnswer } from '../lib/answer/answer-check.js';

const read = (text, quotes, budget = 240) => {
  const result = {
    action: 'explicit',
    reason: 'mind_evidence',
    tentative: true,
    value: null,
    intent: '根据所选来源回答这一事实。',
    evidence: quotes.map((s, i) => ({ id: String(i), at: i + 1, text: s })),
  };
  const data = responseContext(result);
  assert.equal(directMemoryAnswer(text, data), null);
  return renderMemoryContext(data, text, budget);
};

test('a deadline can be checked against both a required lead and travel, in either order', () => {
  const q = '去海湾剧场我最晚几点从家出发？';
  const deadline = '海湾剧场下午三点二十开演。';
  const lead = '海湾剧场要求提前二十五分钟入场。';
  const trip = '从家到海湾剧场要四十五分钟。';
  for (const lines of [
    [trip, deadline, lead],
    [deadline, lead, trip],
  ]) {
    const prompt = read(q, lines);
    assert.match(prompt, /15:20 − 25分钟 − 45分钟 = 14:10/u);
    for (const line of lines) assert(prompt.includes(JSON.stringify(line)));
  }
  for (const other of [
    '从家去棋院要四十五分钟。',
    '去海湾剧场有时要四十五分钟。',
    '海湾剧场要求提前十分钟入场。',
  ]) {
    assert.doesNotMatch(read(q, [lead, deadline, other]), /分钟 = /u);
  }
  assert.doesNotMatch(read('海湾剧场几点开演？', [deadline, lead, trip]), /14:10/u);
  for (const changed of [
    '海湾剧场要求提前二十五分钟入场，这条通知已撤回。',
    '海湾剧场提前二十五分钟入场的要求失效了。',
  ])
    assert.doesNotMatch(read(q, [deadline, changed, trip]), /分钟 = /u);
  assert.doesNotMatch(read(q, ['海湾剧场下午三点才散场。', lead, trip]), /分钟 = /u);
});

test('an arrival lead before a named start is deducted once for the requested trip', () => {
  const q = '去云桥剧院，我最晚几点从家出发？';
  const start = '云桥剧院晚上七点半开演。';
  const lead = '云桥剧院要求在开演前二十分钟到场。';
  const trip = '从家到云桥剧院要四十五分钟。';
  for (const lines of [
    [start, lead, trip],
    [trip, start, lead],
  ]) {
    const prompt = read(q, lines);
    assert.match(prompt, /19:30 − 20分钟 − 45分钟 = 18:25/u);
    for (const line of lines) assert(prompt.includes(JSON.stringify(line)));
  }
  for (const bad of [
    '云桥剧院要求在散场前二十分钟到场。',
    '云桥剧院要求在开演前二十分钟出发。',
    '云桥剧院要求在开演前二十到三十分钟到场。',
    '云桥剧院我在开演前二十分钟到场。',
    '新云桥剧院要求在开演前二十分钟到场。',
    '云桥剧院要求同事在开演前二十分钟到场。',
    '云桥剧院要求在开演前二十分钟到场，后来取消了。',
  ])
    assert.doesNotMatch(read(q, [trip, bad, start]), / = /u, bad);
  for (const bad of [
    '从公司到云桥剧院要四十五分钟。',
    '从家到新云桥剧院要四十五分钟。',
    '从家到云桥剧院往返要四十五分钟。',
    '从家到云桥剧院可能要四十五分钟。',
  ])
    assert.doesNotMatch(read(q, [bad, start, lead]), / = /u, bad);
  assert.doesNotMatch(read(q, [start.replace('开演', '开课'), lead, trip]), / = /u);
  assert.doesNotMatch(read(q.replace('我', '朋友'), [start, lead, trip]), / = /u);
});

test('a trip from work can be counted back from mandatory check-in before class', () => {
  const q = '我去美术馆，最迟几点从公司出门？';
  const start = '美术馆于17:15开课。';
  const lead = '美术馆要求开课前一刻钟签到。';
  const trip = '我从公司到美术馆，步行需要半小时。';
  assert.match(read(q, [start, trip, lead]), /17:15 − 15分钟 − 30分钟 = 16:30/u);
  assert.doesNotMatch(read(q, [start.replace('17:15', '五点一刻'), trip, lead]), / = /u);
  assert.doesNotMatch(read(q, [start, trip, lead, '美术馆要求开课前五分钟签到。']), / = /u);
});

test('a net duration deducts every explicit break once, with both endpoints in the same activity', () => {
  const q = '上周六练琴，扣掉休息时间后共练了多少分钟？';
  const start = '上周六我下午2点20分开始练琴。';
  const end = '上周六我下午4点05分结束了练琴。';
  const rest = '上周六练琴期间我只歇了两次，每次8分钟。';
  assert.match(read(q, [rest, end, start]), /16:05 − 14:20 − 16分钟 = 89分钟/u);
  for (const wrong of [
    rest.replace('练琴', '练字'),
    rest.replace('上周六', '周六'),
    rest.replace('两次', '两三次'),
    rest.replace('每次', '一共'),
    rest.replace('我', '朋友'),
    rest.replace('8', '约8'),
  ])
    assert.doesNotMatch(read(q, [start, end, wrong]), / = /u);
  assert.doesNotMatch(read(q, [start, end, rest, '上周六练琴时我还停过十分钟。']), / = /u);
  assert.doesNotMatch(read(q.replace('扣掉', '含'), [start, end, rest]), / = /u);
  assert.doesNotMatch(read(q, [start, end.replace('4点05', '2点30'), rest]), / = /u);
});

test('an end time includes only the breaks between sessions', () => {
  const q = '周六下午的木工课全部上完是几点？';
  const start = '周六下午的木工课从14点10分开始。';
  const lesson = '周六下午的木工课分两节，每节45分钟。';
  const gap = '周六两节木工课之间休息10分钟。';
  assert.match(read(q, [lesson, gap, start]), /14:10 \+ 90分钟 \+ 10分钟 = 15:50/u);
  assert.match(
    read(q, [start, lesson.replace('两', '三'), '周六木工课每两节之间休息10分钟。']),
    /14:10 \+ 135分钟 \+ 20分钟 = 16:45/u,
  );
  for (const wrong of [
    gap.replace('周六', '周五'),
    gap.replace('两节', '三节'),
    gap.replace('之间', '之后'),
    gap.replace('木工', '雕刻'),
    gap.replace('10分钟', '至少10分钟'),
  ])
    assert.doesNotMatch(read(q, [start, lesson, wrong]), / = /u);
  assert.doesNotMatch(read(q, [start, lesson.replace('两', '三'), gap]), / = /u);
  assert.doesNotMatch(read(q, [start, lesson.replace('下午', '上午'), gap]), / = /u);
  assert.doesNotMatch(read(q, [start, lesson, gap, '周六木工课还要用十分钟点名。']), / = /u);
});

test('a ranked group preserves competing routes and does not prescribe an unverified operation', () => {
  const evidence = (text, lines) =>
    renderMemoryContext(
      {
        tentative: true,
        selectedSources: true,
        sourceOrder: 'relevance',
        evidence: lines.map((quote, i) => ({ id: String(i), at: i + 1, quote })),
      },
      text,
    );
  const trip = evidence('周五从家步行去画展，最晚几点出门？', [
    '周五画展九点开场。',
    '去画展从家走路要二十分钟。',
    '从公司到画展要十分钟。',
    '画展需要提前五分钟到。',
  ]);
  assert.deepEqual(
    trip
      .split('\n')
      .map((s) => JSON.parse(s))
      .slice(1, 3),
    ['去画展从家走路要二十分钟。', '从公司到画展要十分钟。'],
  );
  assert.doesNotMatch(trip, / = /u);
  const count = evidence('剩下的布料最多能做几件完整围裙？', [
    '布料有六米。',
    '布料裁去了七十厘米。',
    '做一件围裙需要八十厘米布料。',
  ]);
  assert.deepEqual(
    count.split('\n').map((s) => JSON.parse(s)),
    ['布料有六米。', '布料裁去了七十厘米。', '做一件围裙需要八十厘米布料。'],
  );
  assert.doesNotMatch(count, / = /u);
});

test('a rate chain requires the right units, event and direction of adjustment', () => {
  const q = '这次灯会的彩纸还缺多少张？';
  const count = '这次灯会一共要做十二盏花灯。';
  const rate = '灯会的花灯每盏需要八张彩纸。';
  const stock = '灯会可用的彩纸库存有三十张。';
  assert.match(read(q, [rate, stock, count]), /12 × 8 − 30 = 66张/u);
  for (const wrong of [
    '灯会的花灯每组需要八张彩纸。',
    '灯会的花灯每盏约需八张彩纸。',
    '灯会的花灯每盏需要八到十张彩纸。',
    '别处的花灯每盏需要八张彩纸。',
    '灯会的花灯每盏需要八张剪纸和三张彩纸。',
  ])
    assert.doesNotMatch(read(q, [count, wrong, stock]), / = /u, wrong);
  assert.doesNotMatch(read(q, [count, rate, '灯会的彩纸退了三十张。']), / = /u);
  assert.doesNotMatch(read(q, ['灯会已经用掉十二盏花灯。', rate, stock]), / = /u);
  assert.doesNotMatch(read(q, [count, rate, stock, '灯会彩纸另买了两包。']), / = /u);
  assert.doesNotMatch(read(q, [count, rate, stock], 75), / = /u);
});

test('whole containers use an exact remainder in the same physical unit', () => {
  const query = '我买的果汁喝掉一部分后，剩下的最多能装满几瓶？';
  const stock = '我买了2.5升果汁。';
  const used = '我喝掉了450毫升果汁。';
  const rate = '我的果汁瓶每瓶装满正好是300毫升。';
  assert.match(read(query, [used, stock, rate]), /2500 − 450 = 2050毫升.*6瓶.*250毫升/u);
  for (const bad of [
    '我的果汁瓶每瓶装满大约是300毫升。',
    '我的橙汁瓶每瓶装满正好是300毫升。',
    '我的果汁瓶每瓶装满正好是300克。',
    '我的果汁瓶每瓶装满正好是0毫升。',
  ])
    assert.doesNotMatch(read(query, [stock, used, bad]), / = /u);
  assert.doesNotMatch(read(query.replace('最多能装满', '至少要用'), [stock, used, rate]), / = /u);
  assert.doesNotMatch(read(query, [stock, used, rate, '我还拿走了300毫升果汁。']), / = /u);
  assert.doesNotMatch(read(query, [stock, used.replace('450', '4500'), rate]), / = /u);
  assert.doesNotMatch(read(query, [stock, used.replace('喝掉了', '又买了'), rate]), / = /u);
  assert.doesNotMatch(read(query.replace('喝掉', '没喝掉'), [stock, used, rate]), / = /u);
  assert.doesNotMatch(read(query.replace('一部分', '700毫升'), [stock, used, rate]), / = /u);
  const fruit = [
    '本次我一共收了1.001千克樱桃。',
    '我把本次收的樱桃分了101克送给同事。',
    '我的樱桃盒每盒装满是150克。',
  ];
  const q = '本次收的樱桃除去送给同事的那部分，剩下的最多能装满几盒？';
  assert.match(read(q, fruit), /1001 − 101 = 900克.*6盒.*余0克/u);
  assert.doesNotMatch(read(q.replace('同事', '家人'), fruit), / = /u);
});

test('a separate price adjustment must have one direction and an intact original', () => {
  const q = '订的叶脉书签一共实付多少元？';
  const count = '我订了九套叶脉书签。';
  const rate = '叶脉书签每套十八元。';
  const fee = '叶脉书签订单要另付运费十二元。';
  assert.match(read(q, [fee, count, rate]), /9 × 18 \+ 12 = 174元/u);
  assert.match(read(q, ['叶脉书签这单立减十二元。', count, rate]), /9 × 18 − 12 = 150元/u);
  assert.doesNotMatch(read(q, [fee, '我退了九套叶脉书签。', rate]), / = /u);
  assert.doesNotMatch(read(q, [fee, '叶脉书签损坏了九套。', rate]), / = /u);
  for (const other of [
    '叶脉书签标价含运费十二元。',
    '叶脉书签每套另付运费十二元。',
    '叶脉书签这单可能立减十二元。',
  ]) {
    assert.doesNotMatch(read(q, [other, count, rate]), / = /u);
  }
  const data = responseContext({
    reason: 'passage_recall',
    action: 'explicit',
    tentative: true,
    value: null,
    evidence: [fee, count, rate].map((s, i) => ({
      id: String(i),
      at: i + 1,
      excerpt: s,
      text: i ? s : s + '这笔费用店家承担。',
    })),
  });
  assert.doesNotMatch(renderMemoryContext(data, q), /174元/u);
});

test('inventory converts exact source units before applying a per-item rate', () => {
  const q = '做完书袋，手里的红绳还剩多少厘米？';
  const roll = '红绳原来有四米，只用来做书袋。';
  const per = '每个书袋需要35厘米红绳。';
  const order = '我要做九个书袋。';
  assert.match(read(q, [per, roll, order]), /400 − 9 × 35 = 85厘米/u);
  for (const bad of [
    '原来有四米半红绳。',
    '红绳原来有四米多。',
    '红绳原来有四克。',
    '原来有四米红绳，之前用过一些。',
  ])
    assert.doesNotMatch(read(q, [per, bad, order]), / = /u);
});

test('stock left after an explicit per-person issue uses the full item and both originals', () => {
  const q = '我的彩纸还剩多少张？';
  const stock = '我原来有八十张彩纸。';
  const issued = '我给十二名学生每人发了三张彩纸。';
  for (const lines of [
    [issued, stock],
    [stock, issued],
  ]) {
    const prompt = read(q, lines);
    assert.match(prompt, /80 − 12 × 3 = 44张/u);
    for (const line of lines) assert(prompt.includes(JSON.stringify(line)));
  }
  for (const other of [
    '我给十二名学生一共发了三张彩纸。',
    '我给十二名学生每人发了三张红色彩纸。',
    '我给十二名学生每人发了三包彩纸。',
    '我给十二到十五名学生每人发了三张彩纸。',
    '我给十二名学生每人要发三张彩纸。',
    '我给十二名学生每人发了三张彩纸，又补了两张。',
    '我给十二名学生每人发了七张彩纸。',
    '昨天我给十二名学生每人发了三张彩纸。',
    '同事给十二名学生每人发了三张彩纸。',
  ])
    assert.doesNotMatch(read(q, [stock, other]), / = /u, other);
  assert.doesNotMatch(read('同事的彩纸还剩多少张？', [stock, issued]), / = /u);
  assert.doesNotMatch(read(q, [stock, issued], 60), / = /u);
});

test('the item may precede the per-person amount when the issue is complete', () => {
  const stock = '我原先准备了20本画册。';
  const q = '我还剩几本画册？';
  const issued = '我给九个人发了画册，每人两本。';
  assert.match(read(q, [stock, issued]), /20 − 9 × 2 = 2本/u);
  assert.match(read(q, [stock, issued.replace('九个', '十个')]), /20 − 10 × 2 = 0本/u);
  for (const other of [
    '我给九个人发了画册，每组两本。',
    '我给九个人发了画册，每人两到三本。',
    '我给九个人发了画册，每人最多两本。',
    '我给九个人发了画册，每人两本图册。',
    '我给九个人发了画册，每人两本，另送了一本。',
  ])
    assert.doesNotMatch(read(q, [stock, other]), / = /u, other);
});

test('a fee per item is not a selling price', () => {
  const q = '买矿泉水一共多少钱？';
  const lines = ['我买了3箱矿泉水。', '矿泉水每箱12瓶。'];
  assert.match(read(q, [...lines, '矿泉水每瓶售价2元。']), /3 × 12 × 2 = 72元/u);
  for (const fee of ['每瓶加收2元押金', '每瓶运费2元', '每瓶2元的保管费', '每瓶可抵2元'])
    assert.doesNotMatch(read(q, [...lines, '矿泉水' + fee + '。']), /72元/u);
});

test('linked originals expose a reading order without turning a candidate into a fact', () => {
  const q = '溪谷冬令营的背包最后交给谁保管？';
  const last = '木槿柜的管理员叫周禾。';
  const first = '溪谷冬令营的背包挂有铜铃。';
  const via = '带铜铃的包交给木槿柜的管理员。';
  const other = '溪谷冬令营的海报让小董保管。';
  const lines = [last, first, other, via];
  const shown = read(q, lines);
  assert.deepEqual(readingPath(q, lines)?.order, [1, 3, 0]);
  assert.deepEqual(
    shown.split('\n').map((s) => JSON.parse(s)),
    lines,
  );
  for (const alt of ['木槿柜的管理员是小徐。', '周禾的任命已撤回。']) {
    const conflict = [first, via, last, alt];
    assert.equal(readingPath(q, conflict), undefined);
    for (const s of conflict) assert(read(q, conflict).includes(JSON.stringify(s)));
  }
});

test('relevance ordering connects different ends of the question across a unique name', () => {
  const q = '展会要带的那件展品配什么底座？';
  const first = '展会定了带姑妈送的陶罐。';
  const via = '姑妈送的陶罐是青色的，紫色那个是我做的。';
  const end = '青色陶罐配木底座，紫色陶罐配铜底座。';
  const noise = '家里的落地灯配玻璃底座。';
  const show = (lines) =>
    renderMemoryContext(
      {
        tentative: true,
        selectedSources: true,
        sourceOrder: 'relevance',
        evidence: lines.map((quote, i) => ({ id: 's' + i, at: i + 1, quote })),
      },
      q,
    );
  for (const lines of [
    [noise, end, first, via],
    [via, noise, first, end],
  ]) {
    const shown = show(lines);
    assert(shown.indexOf(first) < shown.indexOf(via) && shown.indexOf(via) < shown.indexOf(end));
    assert.deepEqual(
      shown.split('\n').map((s) => JSON.parse(s)),
      [first, via, end, noise],
    );
  }
  for (const rival of ['青色和紫色的陶罐也可配石底座。', '之前的通知已撤回。']) {
    const conflict = [end, first, via, rival];
    assert.equal(readingPath(q, conflict), undefined);
    const prompt = show(conflict);
    assert(prompt.indexOf(end) < prompt.indexOf(first) && prompt.includes(rival));
  }
});

test('use the selected departure and travel time to check the clock without claiming actual arrival', () => {
  const a = '我订的轮渡晚上十一点四十出发。';
  const b = '整段航程需要一个半小时。';
  const q = '按时出发的话，这班船几点到港？';
  const prompt = read(q, [a, b]);
  for (const line of [a, b]) assert(prompt.includes(JSON.stringify(line)));
  assert.match(prompt, /23:40 \+ 90分钟 = 次日01:10/u);
  assert.doesNotMatch(prompt, /已核对的答案|实际到港/u);
});
test('clock arithmetic keeps the direction, midnight and elapsed units explicit', () => {
  for (const [q, a, b, calc] of [
    [
      '我几点应该出门？',
      '演出晚上八点一刻开始。',
      '乘车要提前四十五分钟出门。',
      '20:15 − 45分钟 = 19:30',
    ],
    ['船几点到？', '航程要一个半小时。', '我的船22:45出发。', '22:45 + 90分钟 = 次日00:15'],
    [
      '我最晚几点到会场？',
      '我上午有个报告，约的时间是九点零五分。',
      '需要提前一刻钟到会场。',
      '09:05 − 15分钟 = 08:50',
    ],
    ['前后耗时多少分钟？', '我清晨06:44进门。', '离开时手机显示08:09。', '08:09 − 06:44 = 85分钟'],
    [
      '整理账本一共用了多少分钟？',
      '我晚上十一点五十分开始整理账本。',
      '次日00:19完成。',
      '次日00:19 − 23:50 = 29分钟',
    ],
  ]) {
    assert(read(q, [a, b]).includes(calc), q);
  }
});

test('a time check never supplies missing evidence, clipped input, conflicting clocks or a guessed day', () => {
  const a = '轮渡晚上十一点三十出发。',
    b = '预计航程九十分钟。',
    q = '几点到港？';
  for (const lines of [
    [a, '有时要九十分钟，有时要一小时。'],
    [a, '渡轮晚点了，航程改了九十分钟。'],
    [a, '我朋友的班车耗时九十分钟。'],
    [a, '火车九十分钟后发车。'],
    [a, '航程约九十分钟。'],
    ['轮渡十一点三十出发。', b],
    [a, '手机显示01:10。'],
    [a, '轮渡航程不是九十分钟。'],
    [a, '轮渡航程九十分钟左右。'],
    [a, '开船九十分钟后停靠过，但没到目的地。'],
    ['晚班车24:99出发。', b],
  ])
    assert.doesNotMatch(read(q, lines), /分钟 = | = .*分钟/u, lines.join(' '));
  assert.doesNotMatch(read(q, [a, b], 36), /01:00|90分钟/u);
});
test('only one compatible count may be combined with a unit rate across two supplies', () => {
  const a = '春游用的每盒蜡笔装十二支。';
  const b = '我给春游领了六盒蜡笔，还没拆封。';
  const q = '春游带的蜡笔合起来有多少支？';
  const full = read(q, [a, b]);
  assert.match(full, /6盒 × 12支\/盒 = 72支/u);
  assert.match(
    read('这次做饼干要准备多少克面粉？', ['我每盘饼干要用一百五十克面粉。', '要做四盘饼干。']),
    /4盘 × 150克\/盘 = 600克/u,
  );
  assert.match(
    read('这次采购的果汁一共多少毫升？', ['我买了八瓶果汁。', '每瓶果汁是两百五十毫升。']),
    /8瓶 × 250毫升\/瓶 = 2000毫升/u,
  );
  for (const other of [
    b.replace('蜡笔', '铅笔'),
    b.replace('六盒', '六袋'),
    b.replace('六盒', '五六盒'),
    b.replace('六盒', '六点五盒'),
    b.replace('六盒', '不到六盒'),
    b.replace('领了六盒', '没收到六盒'),
    b.replace('六盒', '六盒半'),
    b.replace('领了六盒', '没买六盒'),
    b.replace('领了六盒', '还欠六盒'),
    b + '但换成了七盒。',
    b + '又买了三盒蜡笔。',
  ]) {
    assert.doesNotMatch(read(q, [a, other]), /×/u, other);
  }
  assert.doesNotMatch(read('春游请了多少人？', [a, b]), /×/u);
});
test('inverse travel and delays use opposite signs and never reuse a clipped operand', () => {
  const pair = ['博物馆导览上午九点十分开始。', '从家里到博物馆，路上要四十五分钟。'];
  const q = '要准时听导览，我最晚几点从家出发？';
  assert.match(read(q, pair), /09:10 − 45分钟 = 08:25/u);
  assert.match(
    read('现在导览几点开始？', [pair[0], '导览延迟了四十五分钟。']),
    /09:10 \+ 45分钟 = 09:55/u,
  );
  assert.doesNotMatch(read('几点从博物馆出发？', ['我上午九点十分出发。', pair[1]]), /分钟 = /u);
  const data = {
    tentative: true,
    selectedSources: true,
    evidence: pair.map((quote, i) => ({ id: 'u' + i, at: i, quote })),
  };
  for (const item of [
    { id: 'u0' },
    { at: 0 },
    { sourceForm: 'excerpt' },
    { quote: '同事：' + pair[1] },
  ]) {
    const partial = { ...data, evidence: [data.evidence[0], { ...data.evidence[1], ...item }] };
    assert.doesNotMatch(renderMemoryContext(partial, q), /08:25|分钟 = /u);
  }
  assert.doesNotMatch(read('你能解释热量的变化吗？', pair), /核算|08:25/u);
});
test('two necessary records can be nominated in either order without exposing an unselected third record', async (t) => {
  const { MemoryEngine } = await import('../lib/memory/engine.js');
  const { selectMemory } = await import('../lib/retrieval/selection.js');
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const scope = { role: 'helper', subject: 'owner', speaker: 'owner', audience: ['owner'] };
  const q = '为听导览我最晚几点出门？';
  const records = [
    '下午三点二十开始导览。',
    '听导览需要提前二十五分钟出门。',
    '下班后看展览是20:00。',
  ];
  records.forEach((text, i) =>
    engine.write({
      ...scope,
      text,
      at: i + 1,
      id: String(i + 1),
      facts: [],
      captureEpisodes: 'conversation',
    }),
  );
  let policy;
  const llm = {
    async *stream(request) {
      const { options } = JSON.parse(request.messages[0].content[0].text);
      policy = request.system;
      const ids = [1, 0].map((i) => options.find((o) => o.value === records[i]).id);
      yield {
        type: 'block-end',
        index: 0,
        block: { type: 'text', text: JSON.stringify({ intent: 'fact', ids }) },
      };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };
  const { result } = await selectMemory({
    engine,
    read: { ...scope, at: 10, text: q },
    mind: true,
    reasoner: false,
    llm,
    provider: 'local',
    model: 'reader',
  });
  const data = responseContext(result, null, new Set(), [], q);
  const prompt = renderMemoryContext(data, q);
  assert.match(prompt, /15:20 − 25分钟 = 14:55/u);
  assert.doesNotMatch(prompt, /看展览|20:00/u);
  assert.match(policy, /跨记录/u);
});

test('reading an indirect identity depends on the earlier attribution, not just a role in the latest record', () => {
  const lines = ['排班定了，林宁管灯光，姜涛管场务。', '管场务的同事收走了我的围巾。'];
  const prompt = read('帮忙保管围巾的同事叫什么名字？', lines);
  assert.match(prompt, /姓名/u);
  assert(prompt.includes(lines[0]) && prompt.includes(lines[1]));
  assert.doesNotMatch(read('那间屋子叫什么名字？', lines), /姓名/u);
  assert.doesNotMatch(read('帮忙保管围巾的同事叫什么名字？', lines.slice(-1)), /姓名/u);
});
test('cross-reading does not manufacture a name or number for unsupported questions', () => {
  const lines = ['蜡笔上都贴了标签。', '每盒装得不一样。'];
  assert.match(read('我一共买了几盒蜡笔？', lines), /不要猜/u);
  assert.doesNotMatch(read('蜡笔颜色有几种，分别是什么？', lines), /数值和单位/u);
});

test('when arithmetic is not verified the reader is asked to distinguish the result from intermediate numbers', () => {
  const times = ['我收拾木料从下午到傍晚。', '院子里中间停电有三十分钟。'];
  const prompt = read('扣除停电时间，这次收拾木料一共用了多久？', times);
  assert.match(prompt, /起止|起点/u);
  assert.doesNotMatch(prompt, / = /u);
  assert.match(
    read('今天装货从几点开始的？', ['装货是在下午五点完工的。', '我花了一段时间才装完。']),
    /倒推/u,
  );
  assert.match(read('书架上一共还剩多少册？', ['我给书架补了几套书。', '有些被拿走了。']), /增减/u);
});
