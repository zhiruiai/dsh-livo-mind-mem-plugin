import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { isConversationStatement } from '../lib/memory/extraction.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { responseContext } from '../lib/harness/recall-context.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';
import { namesActor, sameBatch, selectSources } from '../lib/retrieval/evidence-pair.js';

test('the role must be attached to the named person in the current clause', () => {
  const event = '旧物交换日搬书箱的是向荷现在的邻居。';
  assert(namesActor(event, '向荷的邻居是林真。'));
  assert(namesActor(event, '向荷跟我说，她目前的邻居叫林真。'));
  for (const other of [
    '向荷告诉我，陈旭的邻居叫宋琳。',
    '向荷上个月的邻居叫宋琳，现在搬走了。',
    '向荷的同事叫蔡菲，陈旭的邻居叫宋琳。',
    '向荷的邻居叫林真还是陈旭？',
    '向荷以前的邻居叫宋琳。',
  ])
    assert(!namesActor(event, other), other);
  assert(!namesActor('小组派代表搬书。', '这个小组是书友会的团队。'));
  assert(!namesActor('老师带新生报到。', '数学老师是王田。'));
  assert(!namesActor('搬书的是李家宁现在的邻居。', '王家宁现在的邻居叫宋琳。'));
  assert(namesActor('搬书的是李家宁现在的邻居。', '李家宁现在的邻居叫林真。'));
});

test('a clock change scoped to another day does not move this departure', () => {
  const q = '周一西站快线第三班几点出发？';
  const rows = ['周一西站快线首班九点十五出发。', '周一西站快线每隔二十分钟发一班。'];
  for (const extended of [false, true]) {
    const choose = (notice) => selectSources(q, [...rows, notice], extended);
    assert.deepEqual(choose('周四西站快线首班改到上午九点半才出发。'), [0, 1]);
    for (const notice of [
      '周一西站快线首班改到上午九点半出发。',
      '西站快线首班改到周四上午九点半出发。',
      '周一西站快线首班调整到周四上午九点半出发。',
      '周日西站快线首班调整到次日上午九点半出发。',
      '西站快线原定的首班改到九点半。',
      '周四西站快线首班改到上午九点半，周一首班取消。',
    ])
      assert(!choose(notice)?.length, notice);
  }
});

test('short team labels have priority over the preceding verb', () => {
  const q = '甲组带的蜡笔一共几支？';
  assert(!sameBatch(q, '甲组每盒蜡笔装八支。', '乙组领了六盒蜡笔。'));
  assert(!sameBatch(q, '甲组每盒蜡笔装八支。', '我给甲组和乙组总共领了六盒蜡笔。'));
  assert(!sameBatch('红队领了几支蜡笔？', '红队每盒蜡笔装八支。', '蓝队领了六盒蜡笔。'));
  assert(!sameBatch('一班领了几支蜡笔？', '一班每盒蜡笔装八支。', '二班领了六盒蜡笔。'));
  assert(sameBatch(q, '我给甲组的蜡笔每盒装八支。', '发给甲组的有六盒蜡笔。'));
});

// Exercise the private DSH read path with a real store. An offline selector
// exposes the exact evidence that survives when no provider is available.
async function recall(texts, text, options = {}) {
  const scope = { role: 'assistant', speaker: 'owner', subject: 'owner', audience: ['owner'] };
  const engine = new MemoryEngine(':memory:');
  try {
    const at = Date.now();
    for (const [i, value] of texts.entries()) {
      const row = { ...scope, text: value, at: at - texts.length + i, id: 'm' + i };
      engine.write({ ...row, facts: engine.extractFacts(row), captureEpisodes: 'conversation' });
    }
    let calls = 0;
    const { result, plan, states } = await selectMemory({
      engine,
      read: { ...scope, at, text },
      provider: 'local',
      model: 'test',
      mind: true,
      privateArchive: true,
      reasoner: false,
      live: true,
      llm: {
        async *stream() {
          calls++;
          throw Error('offline');
        },
      },
      ...options,
    });
    const prompt = renderMemoryContext(
      responseContext(result, plan, new Set(), states, text),
      text,
    );
    assert([...prompt].length <= 240);
    return { prompt, calls, result };
  } finally {
    engine.close();
  }
}

test('a private archive reranks competing purchases using one bounded embedding batch', async (t) => {
  const q = '我在西街商场买记事本实际付了多少元？';
  const product = '我在西街商场买了两本记事本，每本二十元，没买别的东西。';
  const discount = '结账买记事本时，我用了西街商场的五元券，只有这一项优惠。';
  const noise = Array.from({ length: 14 }, (_, i) => '第' + i + '场画展的墙壁是灰色的。');
  const other = '我在西街商场买了三盒粉笔。';
  const rejected = '我没买记事本，西街商场的记事本标价一元。';
  const semantic = { url: 'http://127.0.0.1:1/v1/embeddings', model: 'fixed' };
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (_, { body }) => {
    const { input } = JSON.parse(body);
    requests.push(input);
    return Response.json({
      data: input.map((s, index) => ({
        index,
        embedding: s === q ? [1, 0] : s === discount ? [1, 0.1] : s === product ? [1, 0.3] : [0, 1],
      })),
    });
  });
  const rows = [...noise, product, discount, other, rejected];
  const { prompt, calls } = await recall(rows, q, { semantic });
  assert(prompt.includes(product) && prompt.includes(discount), prompt);
  assert(!prompt.includes(other) && !prompt.includes(rejected));
  assert.equal(calls, 0);
  assert.equal(requests.length, 1);
  assert.deepEqual(new Set(requests[0]), new Set([q, product, discount, other]));
  const corrected = await recall([...rows, '更正，西街商场买记事本的优惠券作废了。'], q, {
    semantic,
  });
  assert(!corrected.prompt.includes(discount));
  assert.equal(requests.length, 1);
});

function prefer(t, rows, scores) {
  t.mock.method(globalThis, 'fetch', async (_, { body }) => {
    const data = JSON.parse(body).input.map((s, index) => {
      const score = scores[rows.indexOf(s)] ?? 1;
      return { index, embedding: [score, Math.sqrt(1 - score * score)] };
    });
    return Response.json({ data });
  });
  return { semantic: { url: 'http://127.0.0.1:1/v1/embeddings', model: 'fixture' } };
}

test('a vector match must not mix purchases on different days', async (t) => {
  const rows = ['周六我买了三盒蜡笔。', '周日每盒蜡笔装八支。', '周六每盒蜡笔装十二支。'];
  const options = prefer(t, rows, [0.95, 0.85, 0.52]);
  const noise = Array.from({ length: 16 }, (_, i) => '第' + i + '家店出售雨衣。');
  const { prompt } = await recall([...rows, ...noise], '我买的蜡笔一共有多少支？', options);
  assert(prompt.includes(rows[0]) && prompt.includes(rows[2]) && !prompt.includes(rows[1]), prompt);
});

test('a crowded archive keeps explicit alias links ahead of incidental one-term matches', () => {
  const query = '周四橘园茶会递给我雨笠的同事真名叫什么？';
  const main = '周四橘园茶会上，小芷把雨笠递给了我。';
  const alias = '通讯录上小芷是张凡，小米是陈苏。';
  const distractors = ['同事', '真名', '雨笠', '茶会'].flatMap((w) =>
    Array.from({ length: 6 }, (_, i) => '我备忘簿第' + i + '栏专门记' + w + '。'),
  );
  const sources = [main, alias, '橘园茶会准备了九套茶具。', ...distractors];
  for (const rows of [sources, sources.toReversed()]) {
    const ids = selectSources(query, rows, true, 'rank');
    assert(
      ids?.length <= 12 && ids.includes(rows.indexOf(main)) && ids.includes(rows.indexOf(alias)),
    );
  }
});

test('changing someone else’s travel plan cannot revoke an unrelated role', () => {
  const rows = [
    '林溪社木工班有两个人，林杉负责木料，杜玲负责工具。',
    '林溪社两个人中负责木料的人给了我雨衣。',
    '剧团有三个人把出行方式改成自驾。',
  ];
  const noise = Array.from({ length: 14 }, (_, i) => '第' + i + '家店出售雨伞。');
  const ids = selectSources('林溪社谁给了我雨衣？', [...rows, ...noise], true);
  assert.deepEqual(ids, [0, 1]);
});

test('a named role can bridge to an updated household even when the question omits the name', async (t) => {
  const event = '旧物交换日搬书箱的是向荷现在的邻居。';
  const who = '向荷现在的邻居叫陈鹏，上个月的邻居陈杨已经搬走了。';
  const other = '旧物交换日我收到三件毛衣。';
  const more = '旧物交换日我和吴峰整理了桌子。';
  const noise = Array.from({ length: 16 }, (_, i) => '第' + i + '家店出售雨衣。');
  const rows = [event, who, other, more];
  const { prompt } = await recall(
    [...rows, ...noise],
    '旧物交换日是谁搬了书箱？',
    prefer(t, rows, [0.81, 0.39, 0.72, 0.65]),
  );
  assert(prompt.includes(who) && prompt.includes(event), prompt);
});

test('a completed third-party delivery is not a request to the assistant', () => {
  for (const s of [
    '昨天那盆花是我让小吴别帮我送过去的。',
    '昨天图纸是我让小舟禁止替我送过去的。',
    '昨天花瓶究竟是不是我让小白替我送过去的。',
  ])
    assert(!isConversationStatement(s), s);
  assert(isConversationStatement('昨天活动用的花盆是我让小白顺路替我送过去的。'));
  for (const text of [
    '昨天活动用的花盆请小白替我送过去。',
    '替我送一下花盆。',
    '昨天我让你替我送过去的。',
    '如果是我让小白帮我送过去的。',
    '昨天是我让小白替我送过去的，再帮我查地址。',
    '昨天是我让小白替我删除的。',
  ])
    assert(!isConversationStatement(text), text);
});

test('a dated handoff can resolve a nickname using an explicit earlier alias', async (t) => {
  const alias = '大家通讯录上的小航是魏雷，小章是聂琴。';
  const handoff = '上周社团带去的海报是我让小航顺路替我送过去的。';
  const other = '社团本周带去的海报由吕磊整理。';
  const rows = [alias, handoff, other];
  const noise = Array.from({ length: 15 }, (_, i) => '第' + i + '家店出售雨衣。');
  const { prompt } = await recall(
    [...noise, ...rows],
    '上周社团送海报的同事真名叫什么？',
    prefer(t, rows, [0.4, 0.79, 0.71]),
  );
  assert(prompt.includes(alias) && prompt.includes(handoff), prompt);
  for (const correction of [
    '小航的姓名别用了。',
    '小航的备注改为苏珂。',
    '小航的通讯录备注已更新为苏珂。',
  ]) {
    const result = await recall(
      [...noise, ...rows, correction],
      '上周社团送海报的同事真名叫什么？',
      { semantic: { url: 'http://127.0.0.1:1/v1/embeddings', model: 'fixture' } },
    );
    assert(!result.prompt.includes(alias), result.prompt);
  }
});

test('a weekend union can cite two daily totals from a single log and an overlap from another', async (t) => {
  const rows = [
    '河湾美术节周六来了十八名学员，周日来了十三名。',
    '周末河湾美术节有五名学员两天都来了。',
    '周末河湾美术节请了四位厨师。',
  ];
  const noise = Array.from({ length: 15 }, (_, i) => '第' + i + '家店出售雨衣。');
  const { prompt } = await recall(
    [...noise, ...rows],
    '周末河湾美术节，学员去重后共有几位？',
    prefer(t, rows, [0.84, 0.8, 0.61]),
  );
  assert(prompt.includes(rows[0]) && prompt.includes(rows[1]), prompt);
  assert(!prompt.includes(rows[2]), prompt);
});

test('overnight rates can link to a single stay across two dates', async (t) => {
  const rows = [
    '松湖客栈我从周五入住，下周一一早退房，期间一直住这里。',
    '松湖客栈第一晚九十元，续住每晚七十元。',
    '松湖客栈这次接站要三十元。',
  ];
  const noise = Array.from({ length: 15 }, (_, i) => '第' + i + '家店出售雨衣。');
  const { prompt } = await recall(
    [...noise, ...rows],
    '松湖客栈我这次住宿要付多少元？',
    prefer(t, rows, [0.82, 0.87, 0.63]),
  );
  assert(prompt.includes(rows[0]) && prompt.includes(rows[1]), prompt);
  for (const unrelated of [
    '同事在松湖客栈周五入住周日退房，住了两晚。',
    '松湖客栈我原定周五入住周日退房，后来没去。',
  ]) {
    const bad = selectSources(
      '松湖客栈我这次住宿要付多少元？',
      [unrelated, ...rows, ...noise],
      true,
      'rank',
    );
    assert(!bad?.includes(0), unrelated);
  }
});

test('a semantic gap cannot remove movements from the same balance', async (t) => {
  const rows = [
    '周六木工课开始时我带去三十块榉木板。',
    '周六木工课我又领了八块榉木板。',
    '周六木工课制作椅子用掉了六块榉木板。',
    '周六木工课我还送给搭档五块榉木板。',
  ];
  const options = prefer(t, rows, [0.95, 0.5, 0.85, 0.55]);
  const noise = Array.from({ length: 16 }, (_, i) => '第' + i + '家店出售雨衣。');
  for (const ending of ['还有多少块', '剩多少块', '最后有多少块']) {
    const { prompt } = await recall(
      [...rows, ...noise],
      '周六木工课结束后，这批榉木板' + ending + '？',
      options,
    );
    assert(
      rows.every((s) => prompt.includes(s)),
      prompt,
    );
  }
});

test('a duration update on a different day leaves a timed appointment intact', () => {
  const q = '周一上午青山剧场轮到我试音是几点？';
  const rows = ['周一上午青山剧场试音从九点开始，每人十分钟。', '周一上午的试音我抽到第三位。'];
  const choose = (notice) => selectSources(q, [...rows, notice], true);
  assert.deepEqual(choose('青山剧场周三试音改成每人八分钟。'), [0, 1]);
  assert(!choose('青山剧场周一试音改成每人八分钟。')?.length);
  assert(!choose('青山剧场试音改到周三，每人八分钟。')?.length);
});

test('semantic reranking cannot restore an invalidated roster through a shared role', async (t) => {
  const rows = [
    '周四茶艺课主持人把蓝色茶壶借给我。',
    '周四海洋社的主持人是关欣。',
    '周四茶艺课的主持人是薛文。',
    '海洋社的主持人名单作废了。',
  ];
  const noise = Array.from({ length: 16 }, (_, i) => '第' + i + '家店出售雨衣。');
  const { prompt } = await recall(
    [...rows, ...noise],
    '周四茶艺课上谁把蓝色茶壶借给我？',
    prefer(t, rows, [0.9, 0.87, 0.6, 0]),
  );
  assert(!prompt.includes('关欣'), prompt);
});

test('an already scheduled correction can become visible during vector lookup', async (t) => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const scope = { role: 'helper', speaker: 'owner', subject: 'owner', audience: ['owner'] };
  const now = Date.now();
  let clock = now;
  t.mock.method(Date, 'now', () => clock);
  const rows = ['周六我买了三盒蜡笔。', '周六每盒蜡笔装八支。', '周六我买的蜡笔是绿色的。'];
  const noise = Array.from({ length: 16 }, (_, i) => '第' + i + '家店出售雨衣。');
  for (const [i, text] of [...noise, ...rows, '更正，周六买蜡笔的数量记错了。'].entries()) {
    engine.write({
      ...scope,
      text,
      id: 'm' + i,
      at: i === 19 ? now + 100 : now - 100 + i,
      facts: [],
      captureEpisodes: 'conversation',
    });
  }
  const options = prefer(t, rows, [0.95, 0.8, 0.53]);
  const fetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (...args) => {
    clock = now + 300;
    return fetch(...args);
  });
  const { result } = await selectMemory({
    engine,
    read: { ...scope, text: '我买的蜡笔一共有多少支？', at: now },
    provider: 'test',
    model: 'test',
    mind: true,
    live: true,
    privateArchive: true,
    reasoner: false,
    ...options,
    llm: {
      async *stream() {
        throw Error('offline');
      },
    },
  });
  assert(clock > now);
  assert.deepEqual(result.evidence, []);
});

test('combine an evening class size and its fraction, excluding the afternoon session', async () => {
  const question = '周二晚上来的陶笛学员里，之前上过课的有多少人？';
  const whole = '周二晚上有四个陶笛小组，每组来了六个学员。';
  const share = '周二晚上来学陶笛的学员里，四分之一是第一次来。';
  const earlier = '周二下午来的陶笛学员有一半是第一次来。';
  for (const rows of [
    [whole, earlier, share],
    [share, whole, earlier],
  ]) {
    const { prompt } = await recall(rows, question);
    assert(prompt.includes(whole) && prompt.includes(share), prompt);
    assert(!prompt.includes(earlier), prompt);
  }
});

test('long archives keep a short item movement but ignore incidental words and boilerplate', async () => {
  const topic = [
    '周日手工课我带来三十片竹片。',
    '周日手工课制作风筝我用掉了六片竹片。',
    '周日我又买了五片竹片。',
  ];
  const noise = Array.from({ length: 24 }, (_, i) => '我在第' + i + '期杂志看到一张风筝照片。');
  for (const order of [[...topic, ...noise], [...topic, ...noise].reverse()]) {
    const { prompt, calls } = await recall(order, '周日手工课结束，我的竹片还剩多少片？');
    assert(
      topic.every((s) => prompt.includes(s)),
      prompt,
    );
    assert(!prompt.includes('照片'), prompt);
    assert.equal(calls, 0);
  }
});

test('a class event needs its own participants and result, even if the query says 班级', async () => {
  const records = [
    '我们班这次跳绳赛的队长是傅清。',
    '今天上午跳绳决赛我们班赢了，按惯例队长上台领了奖牌。',
  ];
  const question = '今天上午班级跳绳赛决赛后，谁代表我们班上台领了奖牌？';
  const { prompt } = await recall(
    [...records, '上学期我们班跳绳夺冠时是原队长林山领的奖牌。'],
    question,
  );
  assert(
    records.every((s) => prompt.includes(s)),
    prompt,
  );
  assert(!prompt.includes('林山'), prompt);
});

test('an unrelated change of transport does not revoke a departure schedule', async () => {
  const rows = ['东岸码头渡轮首班是09:15。', '东岸码头渡轮每隔二十分钟发一班。'];
  const extra = Array.from({ length: 18 }, (_, i) => '我去第' + i + '家店挑选了花盆。');
  const q = '东岸码头渡轮第三班是几点出发？';
  const archive = [...extra, ...rows, '我们出发前有两位队员把骑行改为步行。'];
  const { prompt } = await recall(archive, q);
  assert(
    rows.every((line) => prompt.includes(line)),
    prompt,
  );
  for (const change of [
    '东岸码头渡轮全线取消了。',
    '渡轮首班改为九点四十五。',
    '我记错了出发时间。',
    '第三班取消出发。',
    '第三班的出发时间改为十一点。',
    '渡轮首班调整到九点四十五。',
  ]) {
    const updated = await recall([...archive, change], q);
    assert(!rows.every((line) => updated.prompt.includes(line)), updated.prompt);
  }
});

test('cancelling a different class on a separate day leaves the requested class intact', async () => {
  const rows = ['周一陶笛课一共来了三十人。', '周一陶笛课的学员里，三分之一是新学员。'];
  const noise = Array.from({ length: 14 }, (_, i) => '第' + i + '家店出售花瓶。');
  const q = '周一陶笛课的老学员有多少人？';
  const { prompt } = await recall([...noise, ...rows, '周三陶笛课取消了。'], q);
  assert(
    rows.every((s) => prompt.includes(s)),
    prompt,
  );
  const moved = await recall([...noise, ...rows, '周一陶笛课改到周三了。'], q);
  assert(!rows.every((s) => moved.prompt.includes(s)), moved.prompt);
});

test('different time slots cannot establish a class percentage', async () => {
  const a = '今天下午陶笛课一共来了三十人。';
  const b = '今天晚上陶笛课的学员里，三分之一是新学员。';
  const other = Array.from({ length: 14 }, (_, i) => '第' + i + '家店出售花瓶。');
  for (const q of ['今天中午陶笛课的老学员有多少人？', '陶笛课的老学员有多少人？']) {
    const { prompt } = await recall([...other, a, b], q);
    assert(!(prompt.includes(a) && prompt.includes(b)), prompt);
  }
});

test('conditional expiry is a schedule rule, an actual withdrawal still wins', async () => {
  const condition = '周二乐器展我预约了下午三点的体验席位，迟到十分钟后不再保留。';
  const adjustment = '周二乐器展公布，体验席位的宽限期延长了五分钟。';
  const rows = [
    condition,
    adjustment,
    ...Array.from({ length: 15 }, (_, i) => '我去第' + i + '家店里选了新琴弦。'),
  ];
  const q = '周二乐器展，我的体验席位最晚保留到几点？';
  const { prompt } = await recall(rows, q);
  assert(prompt.includes(condition) && prompt.includes(adjustment), prompt);
  const expired = await recall([...rows, '周二乐器展不再保留我的体验席位。'], q);
  assert(!expired.prompt.includes(condition), expired.prompt);
});

test('a correction on a connecting word must still invalidate the earlier association', async () => {
  const q = '写生回程时，我把绿画夹还给了谁？';
  const evidence = ['写生回程时，我把绿画夹还给了它的主人。', '写生活动中，绿画夹的主人是阿丽。'];
  const noise = Array.from({ length: 14 }, (_, i) => '第' + i + '家店出售花瓶。');
  const { prompt } = await recall([...noise, ...evidence, '更正，那个主人叫小雪。'], q);
  assert(!prompt.includes('阿丽'), prompt);
});

test('a third movement changes a proportional balance even when the object is followed by punctuation', async () => {
  const rows = ['这批奖状一共准备了四十五张。', '这批奖状已经发出了三分之一。'];
  const noise = Array.from({ length: 14 }, (_, i) => '第' + i + '家店出售花瓶。');
  for (const action of ['发出', '用掉']) {
    const more = '我又' + action + '了五张奖状，都是这批的。';
    const { prompt } = await recall([...noise, ...rows, more], '这批奖状还剩多少张？');
    assert(
      [...rows, more].every((s) => prompt.includes(s)),
      prompt,
    );
    assert(!prompt.includes('30张'), prompt);
  }
});

test('two similar rosters cannot outrank the only note describing the requested action', async () => {
  const event = '周日河畔写生散场时，宋云帮我把画架搬到了东门。';
  const noise = Array.from({ length: 14 }, (_, i) => '第' + i + '家店出售花瓶。');
  const { prompt } = await recall(
    [
      ...noise,
      '周日河畔写生活动名单上有明远和春晓。',
      '周日河畔写生活动名单上还有李东和林月。',
      event,
    ],
    '周日河畔写生活动散场时，谁帮我把画架搬到了东门？',
  );
  assert(prompt.includes(event), prompt);
});

test('incidental verbs in other notes cannot displace a shared object and its owner', async () => {
  const source = [
    '岸边写生回程时，有人把画夹放进了我的背包，封面上印着一只绿海龟。',
    '岸边写生时陈予的画夹上画着白海鸥，唐露的画夹上画着绿海龟。',
  ];
  const noise = Array.from(
    { length: 14 },
    (_, i) => '我把那张第' + i + '号卡放在背包里，回来后就找不到了。',
  );
  const { prompt, result } = await recall(
    [...source, ...noise],
    '岸边写生回来后，放在背包里的画夹要还给谁？',
  );
  assert(
    source.every((s) => prompt.includes(s)),
    prompt,
  );
  assert(!prompt.includes('号卡'), prompt);
  assert.equal(result.reason, 'mind_evidence');
});

test('two plausible owners of the same object keep the event description and both alternatives', async (t) => {
  const target = [
    '周四竹编班散场时，负责修门的人把扳手递给我。',
    '周四竹编班负责修门的人是林杉，负责关灯的是李维。',
    '周四竹编班负责修门的人是赵筝，负责关灯的是詹星。',
  ];
  const noise = Array.from({ length: 14 }, (_, i) => '我去第' + i + '家店选了新琴弦。');
  const other = [
    '我在周四乐团散场时去给学生加课。',
    '周四乐团散场时我把下次上课时间写在了白板上。',
  ];
  const q = '周四竹编班散场时，谁把扳手递给我？';
  const reranked = await recall(
    [...noise, ...target, ...other],
    q,
    prefer(t, [...target, ...other], [0.9, 0.8, 0.63, 0.4, 0.37]),
  );
  assert(
    target.every((s) => reranked.prompt.includes(s)),
    reranked.prompt,
  );
  const { prompt } = await recall([...noise, ...target, ...other], q);
  assert(
    target.every((s) => prompt.includes(s)),
    prompt,
  );
  assert(!prompt.includes('乐团'), prompt);
});

test('a split shipment uses the same named shop and day for total and rejected items', async () => {
  const q = '这次送到北苑花店的郁金香，验收合格的一共有多少支？';
  const records = [
    '今天给北苑花店送了七筐郁金香，一筐装十二支。',
    '北苑花店今天验完货，只挑出了五支磕坏的郁金香，其他都合格。',
  ];
  const others = [
    '今天南苑花店也收了郁金香，他们验收时有八支不合格。',
    '昨天北苑花店订的郁金香每筐装十支。',
  ];
  const archive = Array.from({ length: 14 }, (_, i) => '周四第' + i + '趟轮渡停靠码头。');
  const { prompt } = await recall([...records, ...others, ...archive], q);
  assert(
    records.every((s) => prompt.includes(s)),
    prompt,
  );
  assert(
    others.every((s) => !prompt.includes(s)),
    prompt,
  );
});
