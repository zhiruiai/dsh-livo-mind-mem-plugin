import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { consolidateEpisodes } from '../lib/memory/consolidation.js';
import { responseContext } from '../lib/harness/recall-context.js';
import { selectMemory } from '../lib/retrieval/selection.js';

const scope = { role: 'helper', subject: 'owner', speaker: 'owner', audience: ['owner'] };
const entry = '周日上午陶艺社在东院搭了两个棚子。';

function fixture(t) {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const calls = [];
  const write = (id, at, text, facts = []) =>
    engine.write({ ...scope, id, at, text, facts, captureEpisodes: 'conversation' });
  write('a', 1, '周五同学们在教室把春游照片分好。');
  const llm = {
    async *stream(req) {
      calls.push(req.maxTokens);
      yield {
        type: 'block-end',
        index: 0,
        block: { type: 'text', text: '{"intent":"skip","ids":[]}' },
      };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };
  const read = (text, extra = {}) =>
    selectMemory({
      engine,
      read: { ...scope, text, at: 50 },
      llm,
      provider: 'local',
      model: 'fixture',
      mind: true,
      reasoner: false,
      privateArchive: true,
      ...extra,
    });
  return { engine, calls, write, read };
}

test('a standalone archive entry needs neither a selector nor embeddings', async (t) => {
  const { calls, read } = fixture(t);
  const embeddings = t.mock.method(globalThis, 'fetch', async () => {
    throw Error('unexpected embedding request');
  });
  const { result, plan, states } = await read(entry, {
    semantic: { url: 'http://127.0.0.1:1/embeddings', model: 'fixture' },
  });
  assert.deepEqual(calls, []);
  assert.equal(embeddings.mock.callCount(), 0);
  assert.equal(responseContext(result, plan, new Set(), states, entry), undefined);
});
test('an unrelated field does not make every journal note an online lookup', async (t) => {
  const { calls, write, read } = fixture(t);
  write('color', 2, '书房墙面是米白色的。', [
    { key: '书房墙面', kind: 'fact', value: '米白色', mode: 'explicit' },
  ]);
  await read(entry);
  assert.deepEqual(calls, []);
  write('promise', 3, '以后参加陶艺课时请先提醒准备工具。', [
    {
      key: '陶艺',
      kind: 'commitment',
      cue: '参加陶艺课',
      value: '先提醒准备工具。',
      mode: 'adapt',
    },
  ]);
  const { result } = await read(entry);
  assert(calls.length || result.action === 'adapt');
});

test('completed personal errands can be logged without selecting history', async (t) => {
  const { calls, read } = fixture(t);
  for (const text of [
    '上周日我在后街买了两袋咖啡豆。',
    '周四我在体育馆领了三条毛巾。',
    '昨天我收到了两张新照片。',
    '我在仓库清点完了三十只杯子。',
    '昨晚我在图书室一共待了四十分钟。',
  ])
    await read(text);
  assert.deepEqual(calls, []);
});

test('a measured log entry needs neither a selector nor embeddings', async (t) => {
  const { calls, read } = fixture(t);
  const embeds = t.mock.method(globalThis, 'fetch', async () => {
    throw Error('unexpected embedding request');
  });
  for (const text of [
    '周二我在陶艺社烧了六个杯子。',
    '我在阅览室抄了十二页笔记。',
    '我带回的两箱橘子净重八公斤。',
    '这场读书会我发言用时九分钟。',
    '上次去天台的时候，我摘了六个番茄。',
    '上回在西园给蔷薇浇水，我一共用了四桶水。',
    '上回去乡下写生，回程的车票是十五元。',
    '我在镇上摆摊，早上八点半出摊，下午三点半收摊。',
    '上次去公园，我从下午三点十分跑到四点。',
    '我在西边果园摘了三箱果子，其中一箱重九公斤。',
    '我买的果汁净重三千克，玻璃杯每个最多能装二百克。',
    '周五我在车间焊了两批零件，上午那批有六个。',
    '我去河东那趟，往返车费每人一共十二元，全部结清了。',
    '上回在技术馆，阿杰演示过两次开锁。',
    '我在河堤参加比赛，一共一小时五分钟，其中休息了八分钟。',
  ]) {
    const { result, plan, states } = await read(text, {
      semantic: { url: 'http://127.0.0.1:1/embeddings', model: 'fixture' },
    });
    assert.deepEqual(calls, [], text);
    assert.equal(embeds.mock.callCount(), 0, text);
    assert.equal(responseContext(result, plan, new Set(), states, text), undefined);
  }
});

test('a measurement cannot silence an existing preference or a recent question', async (t) => {
  const { calls, read, write } = fixture(t);
  const text = '上次去天台的时候，我摘了六个番茄。';
  await read(text, { recent: ['上次在菜园的收成如何？'] });
  assert.equal(calls.length, 1);
  write('pref', 2, '收获后我喜欢按重量记账。', [
    { key: '收获', kind: 'preference', mode: 'adapt', cue: '收获', value: '按重量记账' },
  ]);
  const { result } = await read(text);
  assert(calls.length > 1 || result.action === 'adapt');
});

test('a follow-up, correction or active situation retains the normal recall path', async (t) => {
  const { calls, read } = fixture(t);
  for (const text of [
    '上次没说完的春游照片，补充一下。',
    '上次去天台的时候，我摘了六个番茄。这次照办。',
    '上次去天台的时候，我摘了六个番茄，这次也照办。',
    '上次去天台摘了六个番茄这次也照办。',
    '上次去天台的时候，我摘了六个番茄，现在换个地方。',
    '我在西园浇了四桶水，继续上回的记录。',
    '上次去公园，我从下午三点十分跑到四点。明天继续。',
    '我打算三点到四点跑步，还得去取车。',
    '我在西园浇了四桶水，接下来照办。',
    '上次在河东买的是水果，两元一斤，这次再买一斤。',
    '我在工厂焊了两批零件，明天还要接着干。',
    '我在食堂点了两份饭，之前的也算上。',
    '上次去书店门口，和他之前约定付了十五元。',
    '我为了两张车票急得团团转。',
    '一天下来我写不了五页笔记。',
    '我在阅览室抄了十二页笔记。这次照办。',
    '我在阅览室抄了十二页笔记。再算算差额。',
    '我从早上九点到十一点值班。',
    '上次在书店读了三页。这次我读了五页。',
    '接着上次的春游照片聊吧。',
    '周五同学们拍的春游照片在哪。',
    '周五同学们拍的春游照片和上次一样处理。',
    '不对，春游是在周二。',
    '春游照片其实只有三张，不是四张。',
    '除了这周，其他按原计划。',
    '周五同学们拍的那张，能发一份。',
    '不清楚周日的陶艺课安排。',
    '春游照片的分工有变化，周二讲错了。',
    '这个功能需要你解释一下。',
    '我快拍第一张了。',
    '我刚刚在西街买了三本书，现在想退货。',
    '昨天我收到了两张新照片，还要继续筛选。',
    '我又到了上次买了两袋咖啡的地方。',
    '我买了第二盒同款茶叶，也算上第一盒。',
    '我买了第二盒茶叶，一起算个总价。',
    '我买了两罐咖啡，轮到我了。',
    '眼下我买了两袋豆子，还得再去一趟。',
    '周五春游照片是怎么分的？',
    '照上回的分工整理周五的春游照片。',
    '沿用上回的春游照片分工。',
    '再聊聊周五的春游照片。',
    '回到周五同学们的春游照片。',
    '周五春游的安排再讲一遍。',
  ]) {
    const n = calls.length;
    await read(text);
    assert.equal(calls.length, n + 1, text);
  }
  const n = calls.length;
  await read(entry, { recent: ['最近陶艺课有什么活动？'] });
  await read(entry, { reasoner: true });
  await read(entry, { privateArchive: false });
  assert.equal(calls.length, n + 3);
});

test('the private selector receives an explicit turn timeout', async (t) => {
  const { read } = fixture(t);
  let active;
  const llm = {
    async *stream(req) {
      active = req.signal;
      await new Promise((resolve) => setTimeout(resolve, 90));
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };
  await read('接着上次的春游照片聊吧。', { llm, timeoutMs: 5 });
  assert.equal(active?.aborted, true);
});

test('an ineligible proposal window still consolidates and advances its cursor locally', async (t) => {
  const { engine, write } = fixture(t);
  write('habit', 2, '周末我通常去北馆。');
  write('change', 3, '不再去北馆了，改去南馆。');
  for (let i = 4; i <= 10; i++) write('journal-' + i, i, '昨天我写了第' + i + '页日记。');
  const read = { ...scope, at: 50 };
  const propose = t.mock.fn(async () => []);
  assert(engine.topicBatchDue(read));
  const snapshot = await consolidateEpisodes({ engine, read, propose, maxEvents: 20 });
  assert.equal(propose.mock.callCount(), 0);
  assert(snapshot.states.some((s) => s.value === '南馆'));
  assert(engine.commitTopicBatch({ read, ...snapshot }));
  assert(!engine.topicBatchDue(read));
  write('new', 11, '我现在把日记放进书柜。');
  await consolidateEpisodes({ engine, read, propose, maxEvents: 20 });
  assert.equal(propose.mock.callCount(), 1);
});
