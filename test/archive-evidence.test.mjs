import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { responseContext } from '../lib/harness/recall-context.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';
import { sameBatch, selectSources } from '../lib/retrieval/evidence-pair.js';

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

test('two plausible owners of the same object keep the event description and both alternatives', async () => {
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
