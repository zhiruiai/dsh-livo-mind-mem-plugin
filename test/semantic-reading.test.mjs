import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { semanticReading } from '../lib/retrieval/linked-neighbours.js';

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
function fixture(t, extra = [], tied = false) {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const sent = [];
  const rows = [
    ...topic,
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
  const source = engine.listObservations({ ...scope, text: query, at: 100 });
  t.mock.method(globalThis, 'fetch', async (_, { body }) => {
    const data = JSON.parse(body).input.map((s, index) => {
      sent.push(s);
      const i = rows.indexOf(s);
      const a = s === query ? 1 : ([0.84, 0.82, 0.77, 0.73, 0.68, tied ? 0.68 : 0.25][i] ?? 0.2);
      return { index, embedding: [a, Math.sqrt(1 - a * a)] };
    });
    return Response.json({ data });
  });
  return {
    sent,
    run: (config = local, current = () => true) => semanticReading(query, source, config, current),
  };
}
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
