import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { completeReading } from '../lib/retrieval/linked-neighbours.js';

const local = { model: 'fixture', url: 'http://127.0.0.1:8889/v1/embeddings' };
const scope = { role: 'assistant', subject: 'me', speaker: 'me', audience: ['me'] };
const q = '青禾书店早班结束时还剩多少本画册？';
const stock = [
  '青禾书店早班开门时有四十本画册。',
  '青禾书店早班卖出了十本画册。',
  '青禾书店早班又收到五本画册。',
  '青禾书店早班送出了两本画册。',
  '青禾书店早班又卖出了三本画册。',
];

function setup(t, notes, onEmbed) {
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  notes.forEach((text, i) =>
    db.write({
      ...scope,
      id: 'r' + i,
      at: i + 1,
      text,
      facts: [],
      captureEpisodes: 'conversation',
    }),
  );
  const rows = db.listObservations({ ...scope, at: 10, text: q });
  assert.equal(rows.length, notes.length);
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (_, { body }) => {
    const { input } = JSON.parse(body);
    sent.push(...input);
    onEmbed?.();
    return Response.json({ data: input.map((_, index) => ({ index, embedding: [1, 0] })) });
  });
  const complete = ({ config = local, current = () => true, indices = [2, 0] } = {}) => {
    const selected = indices.map((i) => ({ id: 'r' + i, at: i + 1, text: notes[i] }));
    return completeReading(q, rows, selected, config, current);
  };
  return { complete, sent };
}

test('completion restores missing receipts in time order and excludes a tied night shift', async (t) => {
  const night = stock[1].replace('早班', '夜班');
  const { complete, sent } = setup(t, [...stock.slice(0, 4), night]);
  const result = await complete();
  assert.deepEqual(
    result?.evidence.map((r) => r.value),
    stock.slice(0, 4),
  );
  assert.ok(sent.includes(stock[1]) && !sent.includes(night));
});

test('a later withdrawal vetoes the missing receipt', async (t) => {
  const { complete, sent } = setup(t, [...stock.slice(0, 3), '上一条撤回。']);
  assert.equal(await complete({ indices: [1, 0] }), null);
  assert.deepEqual(sent, []);
});

test('remote and disabled indexes receive no question or private text', async (t) => {
  const { complete, sent } = setup(t, stock.slice(0, 3));
  const remote = { ...local, url: 'https://localhost.example.invalid' };
  assert.equal(await complete({ config: remote }), undefined);
  assert.equal(await complete({ config: { ...local, passageCandidates: 0 } }), undefined);
  assert.deepEqual(sent, []);
});

test('stale snapshots are rejected before and after embedding', async (t) => {
  let current = true;
  const { complete, sent } = setup(t, stock.slice(0, 3), () => {
    current = false;
  });
  assert.equal(await complete({ current: () => false }), undefined);
  assert.deepEqual(sent, []);
  assert.equal(await complete({ current: () => current }), undefined);
  assert.ok(sent.includes(q));
});

test('completion never truncates five tied receipts or replaces a full reading', async (t) => {
  const { complete, sent } = setup(t, stock);
  assert.equal(await complete({ indices: [0, 1, 2, 3] }), undefined);
  assert.deepEqual(sent, []);
  assert.equal(await complete(), undefined);
});
