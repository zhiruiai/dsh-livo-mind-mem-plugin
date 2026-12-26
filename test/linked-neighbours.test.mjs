import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { linkedNeighbours } from '../lib/retrieval/linked-neighbours.js';
import { delayReport, statement } from '../lib/retrieval/evidence-pair.js';
import { rankStates } from '../lib/retrieval/semantic.js';
import { responseContext } from '../lib/harness/recall-context.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';

const semantic = { model: 'fixture', url: 'http://127.0.0.1:8889/v1/embeddings' };
const scope = { role: 'assistant', subject: 'm', speaker: 'm', audience: ['m'] };
const q = '松岭的夜班车几点出发，终点站在哪里？';
const notes = [
  '松岭夜班车在西场发车，末站是沿河市场。',
  '西场那趟班车原定晚上八点出发。',
  '修路后河边车站暂时停用，终点调到了花市。',
  '这班车又比预定时间晚开了半小时。',
];
const other = '花市旁的花圃有三十株牡丹。';
const embeddings = new Map([
  [q, [1, 0, 0]],
  [notes[0], [0.86, 0.51, 0]],
  [notes[1], [0.7, 0.71, 0]],
  [notes[2], [0.52, 0.85, 0]],
  [notes[3], [0.48, 0.87, 0]],
  [other, [0.52, -0.85, 0]],
]);
function setup(t, { interrupt, reverse = false } = {}) {
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  const calls = [];
  const add = (text, at, facts = []) =>
    db.write({ ...scope, id: 'n' + at, at, text, facts, captureEpisodes: 'conversation' });
  const order = [...notes, other].map((s, i) => [s, 5 + i * 13]);
  for (const [text, at] of reverse ? order.toReversed() : order) add(text, at);
  for (let i = 0; i < 90; i++) add('河岸车站修路的第' + i + '个文件归档了。', 100 + i);
  const read = { ...scope, at: 250, text: q };
  const options = {
    engine: db,
    read,
    semantic,
    mind: true,
    reasoner: false,
    evidenceSelector: false,
    privateArchive: true,
  };
  t.mock.method(globalThis, 'fetch', async (_, { body }) => {
    const { input } = JSON.parse(body);
    calls.push(input);
    interrupt?.(add);
    return Response.json({
      data: input.map((s, index) => ({ index, embedding: embeddings.get(s) ?? [0, 0, 1] })),
    });
  });
  const ask = async (extra) => (await selectMemory({ ...options, ...extra })).result;
  return { db, read, add, calls, ask };
}

test('a weak query hit beats an unrelated equal-scoring passage through a document link', async (t) => {
  const { db, read, calls, ask } = setup(t, { reverse: true });
  const decision = await ask();
  assert.equal(decision.reason, 'mind_evidence');
  assert.deepEqual(
    decision.evidence.map((e) => e.text),
    notes,
  );
  assert.ok(decision.evidence.every((e) => e.sourceForm === 'whole'));
  assert.equal(decision.value, null);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].length <= 64 && calls[0].includes(other));
  const context = responseContext(decision, null, new Set(), [], q);
  assert.equal(renderMemoryContext(context, q, 42), '');
  assert.ok(notes.every((n) => renderMemoryContext(context, q).includes(n)));
  const again = await linkedNeighbours(q, db.listObservations(read), semantic);
  assert.deepEqual(
    again.evidence.map((e) => e.value),
    notes,
  );
  assert.deepEqual(calls[1], [q]);
});

test('an independent consequence does not withdraw a chain, but an ambiguous change does', async (t) => {
  const { add, ask } = setup(t);
  add('装订机每天能装订五百本。', 201);
  add('改成双排之后装订效率提高了三成。', 202);
  assert.deepEqual(
    (await ask()).evidence.map((e) => e.text),
    notes,
  );
  add('改成直达以后班车用时缩短了十五分钟。', 203);
  assert.deepEqual((await ask()).evidence, []);
});

test('an unsupported change and a bare amendment still veto a link', async (t) => {
  const { db, read } = setup(t);
  const rows = db.listObservations(read);
  for (const value of ['改为东门。', '改成双排之后装订效率提高了三成。', '之前那条作废了。']) {
    const correction = { ...rows[0], id: 'other', key: 'other', value, at: 230 };
    assert.equal(await linkedNeighbours(q, [...rows, correction], semantic), null, value);
  }
});

test('a negative delivery report only explains an observed delay', () => {
  const note = '灯架没有送到，摄影棚开工时间推迟了半小时。';
  assert.equal(statement(note), false);
  assert.equal(delayReport(note), true);
  for (const phrase of ['没有推迟', '可能推迟', '如果推迟', '请推迟', '是否推迟'])
    assert.equal(delayReport(note.replace('推迟', phrase)), false, phrase);
});

test('a weekly setting can change without merging reports from different days', async (t) => {
  const { db, read, add } = setup(t);
  const query = '我的阅读软件周几推送，首页显示什么？';
  const notes = [
    '阅读软件最早每周四推送，首页显示书架。',
    '阅读推送改在周六，首页改为书评。',
    '昨天我把阅读首页恢复成了以前的页面。',
  ];
  embeddings.set(query, [1, 0, 0]);
  notes.forEach((s, i) => {
    add(s, 201 + i);
    embeddings.set(s, [1, i / 3, 0]);
  });
  const ask = () =>
    linkedNeighbours(
      query,
      db.listObservations(read).filter((r) => r.at >= 100),
      semantic,
    );
  assert.deepEqual(
    (await ask())?.evidence.map((r) => r.value),
    notes,
  );
  add('阅读的另一台设备每周日推送。', 221);
  assert.ok(!(await ask()));
});

test('a closed bill keeps its original quantities and declines an outside payment or revocation', async (t) => {
  const { db, read, add, calls } = setup(t);
  const query = '取货时算上运费，我还要付给玻璃厂多少钱？';
  const bill = [
    '我在玻璃厂订了八只杯子，每只三十元。',
    '玻璃厂收我二十元运费。',
    '我给玻璃厂交了八十元定金，取货时抵扣。',
  ];
  bill.forEach((s, i) => add(s, 201 + i));
  const rows = db.listObservations(read).filter((r) => r.at >= 100);
  const ask = (extra) => linkedNeighbours(query, [...rows, ...extra], semantic);
  const chain = await ask([]);
  assert.deepEqual(
    chain.evidence.map((r) => r.value),
    bill,
  );
  for (const value of ['运费又另加了五元。', '玻璃厂后来取消了订单。', '之前那条作废了。']) {
    assert.ok(!(await ask([{ ...rows[0], id: 'new', at: 225, value }])), value);
  }
  assert.equal(calls.length, 0);
});

test('a time deduction keeps both ends and all interruptions across midnight', async (t) => {
  const { add, ask, read, calls } = setup(t);
  const notes = [
    '我昨晚九点开始剪短片，今天凌晨两点完工。',
    '剪短片时从昨晚十一点到今天凌晨一点一直在等配音。',
    '我在短片剪辑期间另休息了二十分钟。',
  ];
  notes.forEach((s, i) => add(s, 201 + i));
  const result = await ask({
    read: { ...read, text: '扣除等待和休息，我实际剪短片用了几小时几分钟？' },
  });
  assert.deepEqual(
    result.evidence.map((r) => r.text),
    notes,
  );
  assert.equal(calls.length, 0);
});

test('a processing fee is not an addition operator', async (t) => {
  const { db, read, calls } = setup(t);
  assert.equal(
    await linkedNeighbours(
      '我订的桌布，布料和加工费一共是多少元？',
      db.listObservations(read),
      semantic,
    ),
    undefined,
  );
  assert.equal(calls.length, 0);
});

test('a transfer margin needs the arriving vehicle before the walk and connection', async (t) => {
  const { db, read, add } = setup(t);
  const query = '我走到专列站台时离发车还有几分钟？';
  const legs = [
    '旅游大巴上午七点到站。',
    '从大巴下车到走到专列站台，我用了十一分钟。',
    '我换乘的专列上午八点发车。',
  ];
  for (const [i, s] of legs.entries())
    embeddings.set(
      s,
      [
        [0.62, 0.75, 0],
        [1, 0.1, 0],
        [0.84, 0.54, 0],
      ][i],
    );
  embeddings.set(query, [1, 0, 0]);
  legs.forEach((value, i) => add(value, 201 + i));
  const ask = () =>
    linkedNeighbours(
      query,
      db.listObservations(read).filter((r) => r.at >= 100),
      semantic,
    );
  const hit = await ask();
  assert.deepEqual(
    hit?.evidence.map((r) => r.value),
    legs,
  );
  add('另一班大巴上午八点到站。', 211);
  assert.ok(!(await ask()));
});

test('parallel chains require independent names on each edge even when the topic changes', async (t) => {
  const { db, read, add } = setup(t);
  const query = '春季花展金奖是谁去领的，回程坐了什么车？';
  const rows = [
    '春季花展的金奖是水仙，银奖是牡丹。',
    '水仙来自南山，牡丹来自东岭。',
    '南山派小刘去领证，东岭派小郑去领证。',
    '小刘回程坐大巴，小郑回程坐电车。',
  ];
  embeddings.set(query, [1, 0, 0]);
  const vectors = [
    [1, 0, 0],
    [0.65, 0.76, 0],
    [0.6, -0.8, 0],
    [0.5, 0, 0.86],
  ];
  rows.forEach((s, i) => {
    add(s, 201 + i);
    embeddings.set(s, vectors[i]);
  });
  const ask = () =>
    linkedNeighbours(
      query,
      db.listObservations(read).filter((r) => r.at >= 100),
      semantic,
    );
  assert.deepEqual(
    (await ask())?.evidence.map((r) => r.value),
    rows,
  );
  add('小刘最近换了工作。', 210);
  assert.ok(!(await ask()));
});

test('pair scoring stays local to one authenticated batch and cannot outlive it', async (t) => {
  const { db, read, calls } = setup(t);
  const states = db.listObservations(read).filter((r) => notes.includes(r.value));
  let borrowed;
  const result = await rankStates({
    text: q,
    states,
    config: semantic,
    connect(ranked, similarity) {
      borrowed = similarity;
      assert.equal(similarity('foreign', ranked[0].key), 0);
      assert.ok(similarity(ranked[1].key, ranked[2].key) > 0.8);
    },
  });
  assert.ok(result.every((r) => Object.keys(r).length === 2));
  assert.equal(borrowed(result[1].key, result[2].key), 0);
  assert.equal(await rankStates({ text: q, states: [{ ...states[0] }], config: semantic }), null);
  assert.equal(calls.length, 1);
});

test('a revision in flight and a later hidden correction cannot leave a partial link', async (t) => {
  const { ask } = setup(t, { interrupt: (add) => add('之前那次更正撤回了。', 220) });
  assert.equal((await ask()).evidence.length, 0);
});

test('a hidden amendment vetoes the complete group and privacy gates prevent expansion', async (t) => {
  const { db, add, ask, calls, read } = setup(t);
  const raw = db.listObservations(read);
  assert.equal(
    await linkedNeighbours(q, raw, { ...semantic, url: 'https://example.invalid/' }),
    undefined,
  );
  assert.equal(calls.length, 0);
  assert.equal((await ask({ suppressHistory: true })).evidence.length, 0);
  assert.equal(calls.length, 0);
  add('前面那条作废了。', 230, [
    { kind: 'preference', mode: 'adapt', key: 'hidden', value: '取消' },
  ]);
  assert.equal((await ask()).evidence.length, 0);
});
