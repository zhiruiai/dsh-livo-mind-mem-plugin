import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { semanticReading } from '../lib/retrieval/linked-neighbours.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { responseContext } from '../lib/harness/recall-context.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';
import { recoverMemoryAnswer } from '../lib/answer/answer-check.js';

const scope = { role: 'assistant', speaker: 'owner', subject: 'owner', audience: ['owner'] };
const query = '长桥车展布置好以后，一共还剩多少张票？';
const topic = [
  '长桥车展打了六百张票。',
  '长桥车展开门前卖掉了两百张票。',
  '展位搭建组领了七十张入场券。',
  '志愿者在长桥车展又发出五十张票。',
  '搭建组交还两打没有使用的入场券。',
];
const local = { model: 'fixture', url: 'http://127.0.0.1:8889/v1/embeddings' };
function fixture(t, extra = [], tied = false, question = query, leads = topic) {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const sent = [];
  const rows = [
    ...leads,
    ...extra,
    ...Array.from({ length: 65 }, (_, i) => '河边那棵树上有第' + i + '个鸟窝。'),
  ];
  for (const [i, text] of rows.entries())
    engine.write({
      ...scope,
      id: 'q' + i,
      at: i + 1,
      text,
      facts: [],
      captureEpisodes: 'conversation',
    });
  const read = { ...scope, text: question, at: 100 };
  const source = engine.listObservations(read);
  t.mock.method(globalThis, 'fetch', async (_, { body }) => {
    const data = JSON.parse(body).input.map((s, index) => {
      sent.push(s);
      const i = rows.indexOf(s);
      const a = s === question ? 1 : ([0.84, 0.82, 0.77, 0.73, 0.68, tied ? 0.68 : 0.25][i] ?? 0.2);
      return { index, embedding: [a, Math.sqrt(1 - a * a)] };
    });
    return Response.json({ data });
  });
  return {
    sent,
    run: (config = local, current = () => true) =>
      semanticReading(question, source, config, current),
    async context() {
      const { result } = await selectMemory({
        engine,
        read,
        privateArchive: true,
        mind: true,
        semantic: local,
        reasoner: false,
        evidenceSelector: 'adaptive',
        llm: { async *stream() {} },
        provider: 'local',
        model: 'fixture',
      });
      return responseContext(result, null, new Set(), [], question);
    },
  };
}
test('overnight evidence is readable without certifying a single day or inventing a calculation', async (t) => {
  const q = '昨晚那趟观星巴士实际开了多少分钟？';
  const notes = [
    '昨晚观星巴士十点从北站发车。',
    '今天早上五点观星巴士到了山顶。',
    '观星巴士半路停车休息了四十分钟。',
    '山顶观景台早上六点开放。',
    '我到北站时在站外拍了一张合照。',
  ];
  const ctx = await fixture(t, [], false, q, notes).context();
  assert.equal(ctx?.reason, 'archive_candidates');
  assert.equal(ctx.selectedSources, undefined);
  const text = renderMemoryContext(ctx, q);
  for (const line of notes) assert.ok(text.includes(JSON.stringify(line)));
  assert.doesNotMatch(text, /已核对|最终对象|逐步|列式复算/u);
  assert.equal(renderMemoryContext(ctx, q, 40), '');
});
function nightMarket(t, ...later) {
  const q = '旧书夜市给我盖纪念章的摊主养了哪只小猫？';
  const notes = [
    '旧书夜市给我盖纪念章的摊位挂着蓝布帘。',
    '旧书夜市的摊主里，棉花糖跟晴雨伞是养猫的两个人。',
    '棉花糖的小猫叫年糕，晴雨伞的小猫叫元宵。',
    '旧书夜市的猫咪画册卖得很快。',
    '我在旧书夜市还买了几个纪念章。',
  ];
  const bridge = '挂蓝布帘的是晴雨伞，绿布帘的才叫棉花糖。';
  const other = '那张挂着蓝布帘的照片拍糊了。';
  return { ...fixture(t, [bridge, other, ...later], false, q, notes), notes, bridge };
}
test('the reader can recover a bridge outside the semantic shortlist, never a one-sided match', async (t) => {
  const { run, notes, bridge } = nightMarket(t);
  const hit = await run();
  assert.deepEqual(
    hit?.evidence.map((r) => r.value),
    [...notes, bridge],
  );
});
test('a withdrawal naming only the intermediate source blocks the whole reading', async (t) => {
  const { run, context } = nightMarket(t, '蓝布帘的摊主归属有误，那条作废。');
  assert.equal(await run(), null);
  assert.ok(!(await context())?.evidence?.length);
});
test('unrelated corrections leave the intermediate source intact', async (t) => {
  const { run, bridge } = nightMarket(t, '公交车的末班时间有误，那条作废。');
  assert.ok((await run())?.evidence.some((x) => x.value === bridge));
});
test('the first quote alone cannot disprove an amount supported by several candidates', () => {
  const q = '我买的长桥车展门票一共花了多少钱？';
  const ctx = {
    reason: 'archive_candidates',
    tentative: true,
    evidence: [{ quote: '我在长桥车展买了两张门票。' }, { quote: '长桥车展门票每张三十元。' }],
  };
  assert.equal(recoverMemoryAnswer('60元', q, ctx), '60元');
  assert.equal(recoverMemoryAnswer('不知道', q, ctx), '不知道');
});
test('a verbatim request cannot treat the first semantic candidate as a quotation', async (t) => {
  const q = '关于长桥车展的原句？';
  const { run, sent } = fixture(t, [], false, q);
  assert.equal(await run(), undefined);
  assert.deepEqual(sent, []);
  const draft = {
    action: 'explicit',
    tentative: true,
    reason: 'archive_candidates',
    evidence: topic.map((text, i) => ({ id: String(i), at: i + 1, text })),
  };
  assert.equal(responseContext(draft, null, new Set(), [], q)?.action, 'missing');
});
test('semantic reading retains an indirect receipt before lexical pruning and reuses the local index', async (t) => {
  const { sent, run } = fixture(t);
  const hit = await run();
  assert.deepEqual(
    hit?.evidence.map((r) => r.value),
    topic,
  );
  sent.length = 0;
  await run();
  assert.deepEqual(sent, [query]);
});
test('a tied sixth source cannot be silently left out', async (t) => {
  const { run } = fixture(t, ['长桥车展收回三张票。'], true);
  assert.equal(await run(), undefined);
});
test('a correction outside the selected cluster prevents a stale reading', async (t) => {
  const { run } = fixture(t, ['长桥车展的发票数有误，之前说的作废。']);
  assert.ok(!(await run()));
});
test('archive guidance is optional and cannot crowd out a quote or override a response format', () => {
  const ctx = { reason: 'archive_candidates', evidence: topic.map((quote) => ({ quote })) };
  const lines = '用户先后说过（按时间顺序）：' + topic.map((s) => JSON.stringify(s)).join('\n');
  assert.equal(renderMemoryContext(ctx, query + '只给数字。'), lines);
  assert.equal(renderMemoryContext(ctx, '长桥车展的票一共能卖几天？'), lines);
  assert.equal(renderMemoryContext(ctx, '车展的入场券交给了谁？'), lines);
  assert.equal(renderMemoryContext(ctx, query, [...lines].length), lines);
  assert.equal(renderMemoryContext(ctx, query, [...lines].length - 1), '');
  assert.match(renderMemoryContext(ctx, query), /列式复算/u);
});
test('a local archive read never reaches a remote encoder or outlives its visibility check', async (t) => {
  const { sent, run } = fixture(t);
  assert.equal(await run({ ...local, url: 'https://localhost.invalid/embeddings' }), undefined);
  assert.deepEqual(sent, []);
  assert.equal(await run(local, () => sent.length === 0), undefined);
  assert.equal(sent.length, 64);
});
test('historical relative clauses do not override explicit instructions', (t) => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const text = '这次给花房送来的那批玫瑰，白色的有几只？';
  assert.notEqual(engine.recall({ ...scope, at: 101, text }).reason, 'current_instruction');
  assert.equal(
    engine.recall({ ...scope, at: 101, text, instruction: '不要使用记录' }).reason,
    'current_instruction',
  );
  assert.equal(
    engine.recall({ ...scope, at: 101, text: '这次给我写一封简短的邀请信。' }).reason,
    'current_instruction',
  );
});
