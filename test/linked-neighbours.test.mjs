import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { isConversationStatement } from '../lib/memory/extraction.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { linkedNeighbours, missingPremises } from '../lib/retrieval/linked-neighbours.js';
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
  for (const value of [
    '改为东门。',
    '改成双排之后装订效率提高了三成。',
    '之前那条作废了。',
    '上一条撤回。',
  ]) {
    const correction = { ...rows[0], id: 'other', key: 'other', value, at: 230 };
    assert.equal(await linkedNeighbours(q, [...rows, correction], semantic), null, value);
  }
});

test('a private follow-up rechecks expiry before each embedding batch', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (_, { body }) => {
    const { input } = JSON.parse(body);
    sent.push(...input);
    t.mock.timers.tick(1000);
    return Response.json({ data: input.map((_, index) => ({ index, embedding: [1, 0] })) });
  });
  for (const persistObservations of [false, true]) {
    const engine = new MemoryEngine(':memory:', { observationDays: 1 });
    t.after(() => engine.close());
    const now = Date.now();
    const rest = Array.from({ length: 16 }, (_, i) => '公交站的第' + i + '份失物记录已经归档。');
    for (const [i, text] of [...notes, ...rest].entries())
      engine.write({
        ...scope,
        text,
        id: 'e' + i,
        facts: [],
        captureEpisodes: 'conversation',
        at: i === 0 ? now - 86400000 + 500 : now - 30 + i,
      });
    const read = { ...scope, at: now, text: q };
    assert(engine.listObservations(read).some((r) => r.value === notes[0]));
    const pending = selectMemory({
      engine,
      read,
      semantic: { ...semantic, persistObservations },
      mind: true,
      privateArchive: true,
      evidenceSelector: 'adaptive',
      reasoner: false,
      live: true,
    });
    if (!persistObservations) t.mock.timers.tick(1000);
    assert.deepEqual((await pending).result.evidence, []);
    assert(!sent.includes(notes[0]));
  }
  assert(sent.includes(q));
});

test('a recurring rule and its reference day can support the same event in a long archive', async (t) => {
  const { db, read, add, ask, calls } = setup(t);
  const rows = [
    '春季的灯影展在三月开幕。',
    '灯影展每月只在第三个星期四开放。',
    '那年看灯影展时，三月一日是星期五。',
  ];
  rows.forEach((s, i) => add(s, 200 + i));
  const query = { ...read, text: '春季的灯影展在几月几日开放？' };
  const result = await ask({ read: query, evidenceSelector: 'adaptive' });
  assert.deepEqual(
    result.evidence.map((e) => e.text),
    rows,
  );
  assert.equal(calls.length, 0);
  add('上一条撤回。', 205);
  assert.deepEqual((await ask({ read: query })).evidence, []);
});

test('a named periodical wins over an unrelated activity sharing the venue prefix', async (t) => {
  const { db, read, add } = setup(t);
  const lines = [
    '在花园书店读到的《云帆》是当年最薄的那本。',
    '花园书店当年的《云帆》只有春季和夏季两本。',
    '那一年《云帆》的夏季刊比春季刊薄。',
    '那一年的《云帆》春季刊画的是海燕，夏季刊画的是芦苇。',
  ];
  const q = '在花园书店读到的那本《云帆》画的是什么？';
  [
    '花园施工先铺好石板。',
    '花园施工接下来要种树。',
    ...lines,
    '前一年《云帆》每一期画的都是小船。',
  ].forEach((s, i) => add(s, 201 + i));
  const result = await linkedNeighbours(q, db.listObservations(read), semantic);
  assert.deepEqual(
    result?.evidence.map((r) => r.value),
    lines,
  );
});

test('a speed change is an interval boundary but a later retraction still vetoes it', async (t) => {
  const { db, read, add, calls } = setup(t);
  const lines = [
    '这节网课的录像一共有六十分钟。',
    '网课开始我用正常速度看了二十分钟。',
    '从网课第二十分钟起，我换成了两倍速看到结束。',
  ];
  lines.forEach((s, i) => add(s, 201 + i));
  const check = () => {
    const rows = db.listObservations(read);
    return missingPremises(
      '网课录像实际播放了多少分钟？',
      rows,
      rows.filter((r) => lines.includes(r.value)),
      semantic,
      () => true,
    );
  };
  assert.deepEqual(await check(), []);
  add('上一条撤回。', 210);
  assert.equal(await check(), null);
  assert.equal(calls.length, 0);
});

test('the complete bill can include a non-price condition and must exclude a competing customer', async (t) => {
  const { add, ask } = setup(t);
  const query = '明月去雪岭滑雪，折扣算上以后我还得交多少钱？';
  const rows = [
    '明月在雪岭租装备，一天八十块。',
    '我给明月付过一百块定金，雪岭那边说会抵租金。',
    '明月已经决定了，在雪岭一共滑三天。',
    '雪岭还给了明月一张减二十块的折扣券。',
  ];
  const other = '雪岭那边小夏滑了五天，给他打了八折。';
  [...rows, other].forEach((s, i) => add(s, i + 202));
  const read = { ...scope, text: query, at: 250 };
  const result = await ask({ read, evidenceSelector: 'adaptive' });
  assert.deepEqual(
    result.evidence.map((e) => e.text),
    rows,
  );
  add('之前那条作废了。', 210);
  assert.deepEqual((await ask({ read })).evidence, []);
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

test('a scheduled inspection is a time anchor, but a request to check is not', async (t) => {
  const { db, add, read, calls } = setup(t);
  const lines = [
    '展厅的签售区上午十一点接受检查。',
    '签售区的检查时间提前了二十分钟。',
    '检查开始前我得预留半小时摆桌子。',
  ];
  assert.ok(isConversationStatement(lines[2]));
  for (const s of [
    '检查开始前的人员名单。',
    '检查开始前请预留半小时。',
    '检查结束后我得花十分钟收拾，帮我叫车。',
  ])
    assert.ok(!isConversationStatement(s));
  [...lines, '仓库搬桌子用了五分钟。', '印厂检查后决定退货。'].forEach((s, i) => add(s, 200 + i));
  const chain = await linkedNeighbours(
    '签售区最晚几点要开始摆桌子？',
    db.listObservations(read),
    semantic,
  );
  assert.deepEqual(
    chain?.evidence.map((r) => r.value),
    lines,
  );
  assert.equal(calls.length, 0);
});

test('a return journey can refer to a waypoint, but not to a different trip', async (t) => {
  const { db, read, add } = setup(t);
  const lines = [
    '我徒步去月潭，从家到钟楼走了两公里。',
    '从钟楼到月潭还有八百米。',
    '回来经过钟楼，因绕道比去程多走六十米。',
  ];
  lines.forEach((s, i) => add(s, 201 + i));
  const rows = db.listObservations(read);
  const ask = (replacement) =>
    linkedNeighbours(
      '我去月潭徒步，往返多少米？',
      rows.map((r) => (r.value === lines[2] ? { ...r, value: replacement } : r)),
      semantic,
    );
  assert.deepEqual(
    (await ask(lines[2]))?.evidence.map((r) => r.value),
    lines,
  );
  for (const note of [
    '钟楼高六十米。',
    '上次经过钟楼比去程多走了六十米。',
    '朋友经过钟楼比去程多走了六十米。',
  ])
    assert.ok(!(await ask(note)));
});

test('retain the connecting service delay only with independent labels and one update', async (t) => {
  const { db, read, add } = setup(t);
  const lines = [
    '我坐的地铁原定八点到青松车站。',
    '地铁早了两分钟到青松车站。',
    '我在青松车站走了三分钟换乘八点半的海滨快线。',
    '海滨快线因为下雨推迟了十分钟发车。',
  ];
  lines.forEach((s, i) => add(s, 201 + i));
  const ask = () =>
    linkedNeighbours('我在青松车站等海滨快线等了几分钟？', db.listObservations(read), semantic);
  assert.deepEqual(
    (await ask())?.evidence.map((r) => r.value),
    lines,
  );
  add('另一班海滨快线提前了五分钟发车。', 210);
  assert.ok(!(await ask()));
});

test('a class count cannot split an invoice, but two distinct named classes must stay separate', async (t) => {
  const { db, read, add } = setup(t);
  const lines = [
    '周六的陶艺班上午六名学员，下午八名。',
    '陶艺班收取每位九十元学费。',
    '这两班陶艺班的学员每人用了五元材料。',
  ];
  lines.forEach((s, i) => add(s, 201 + i));
  const rows = db.listObservations(read);
  const ask = (last) =>
    linkedNeighbours(
      '周六两班陶艺班学费扣完材料费还剩多少钱？',
      rows.map((r) => (r.value === lines[2] ? { ...r, value: last } : r)),
      semantic,
    );
  assert.deepEqual(
    (await ask(lines[2]))?.evidence.map((r) => r.value),
    lines,
  );
  assert.ok(!(await ask('陶艺班另一场课每人花了五元材料费。')));
});

test('a retained charge survives a refund without importing a coupon for a different item', async (t) => {
  const { add, db, read } = setup(t);
  const lines = [
    '秋季市集买了五本诗集，每本二十元。',
    '市集订单退了两本诗集，按原价退款。',
    '市集订单另收了八元邮费，退货时没退邮费。',
  ];
  [...lines, '那套毛笔是从西安寄来的。', '寄那套毛笔时用了一张三元邮费券。'].forEach((s, i) =>
    add(s, 200 + i),
  );
  const ask = () =>
    linkedNeighbours(
      '秋季市集退货后算上邮费我实际付了多少钱？',
      db.listObservations(read),
      semantic,
    );
  assert.deepEqual(
    (await ask())?.evidence.map((r) => r.value),
    lines,
  );
  add('邮费还有两元没结清。', 208);
  assert.ok(!(await ask()));
});

test('an adjacent weekday can close a single interrupted session but cannot skip days', async (t) => {
  const { add, db, read } = setup(t);
  const lines = [
    '我星期日晚上十一点开始整理书架。',
    '整理书架期间我休息了十分钟。',
    '周一凌晨一点整理书架完工。',
  ];
  lines.forEach((s, i) => add(s, 201 + i));
  const ask = (day) =>
    linkedNeighbours(
      '扣掉休息，我整理书架用了多少分钟？',
      db.listObservations(read).map((r) => ({ ...r, value: r.value.replace('周一', day) })),
      semantic,
    );
  assert.deepEqual(
    (await ask('周一'))?.evidence.map((r) => r.value),
    lines,
  );
  assert.ok(!(await ask('周二')));
});

test('a planting count includes trays, losses and recipients, even when the unit changes', async (t) => {
  const { db, read, add } = setup(t);
  const lines = [
    '露台的豆苗买了三盘。',
    '豆苗每盘二十棵。',
    '豆苗有六棵没成活。',
    '剩余豆苗平分到九个花盆。',
  ];
  lines.forEach((s, i) => add(s, 201 + i));
  const chain = await linkedNeighbours(
    '露台花盆里每盆豆苗有几棵？',
    db.listObservations(read),
    semantic,
  );
  assert.deepEqual(
    chain?.evidence.map((r) => r.value),
    lines,
  );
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
