import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { archiveNeighbours, completeReading } from '../lib/retrieval/linked-neighbours.js';
import { isConversationStatement } from '../lib/memory/extraction.js';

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

function setup(t, notes, onEmbed, vector = () => [1, 0]) {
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
  const rows = db.listObservations({ ...scope, at: notes.length + 10, text: q });
  assert.equal(rows.length, notes.length);
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (_, { body }) => {
    const { input } = JSON.parse(body);
    sent.push(...input);
    onEmbed?.();
    return Response.json({ data: input.map((s, index) => ({ index, embedding: vector(s) })) });
  });
  const complete = ({ config = local, current = () => true, indices = [2, 0] } = {}) => {
    const selected = indices.map((i) => ({ id: 'r' + i, at: i + 1, text: notes[i] }));
    return completeReading(q, rows, selected, config, current);
  };
  return { complete, sent, rows };
}

const noise = Array.from({ length: 70 }, (_, i) => '周末去公园走了第' + (i + 1) + '条小路。');
const nearStock = (s) => (s === q || stock.includes(s) ? [1, 0] : [0, 1]);

test('independent ranking finds the entire topic with zero or one lead and caches only the sources', async (t) => {
  const notes = [...stock.slice(0, 4), ...noise];
  const { rows, sent } = setup(t, notes, undefined, nearStock);
  const search = (selected) => archiveNeighbours(q, rows, selected, local, () => true);
  assert.deepEqual(
    (await search([])).evidence.map((r) => r.value),
    stock.slice(0, 4),
  );
  assert(sent.includes(noise.at(-1)));
  sent.length = 0;
  const hit = await search([{ id: 'r1', at: 2, text: stock[1] }]);
  assert.equal(hit.evidence.length, 4);
  assert.deepEqual(sent, [q]);
});

test('an archive search cannot break a five-way tie, use a remote server or ignore expiry', async (t) => {
  let live = true;
  const { rows, sent } = setup(
    t,
    [...noise, ...stock],
    () => {
      live = false;
    },
    nearStock,
  );
  const search = (config, current) => archiveNeighbours(q, rows, [], config, current);
  assert.equal(
    await search({ ...local, url: 'http://localhost.example.com' }, () => true),
    undefined,
  );
  assert.deepEqual(sent, []);
  assert.equal(await search(local, () => live), undefined);
  assert.equal(sent.length, 64);
  assert.equal(await search(local, () => true), undefined);
});

test('a receipt withdrawn after the last sale cannot become a dense-only answer', async (t) => {
  const { rows } = setup(t, [...noise, ...stock.slice(0, 4), '上一条撤回。'], undefined, nearStock);
  assert.equal(await archiveNeighbours(q, rows, [], local, () => true), null);
});

test('a stated service fee is a record, but a request to the assistant remains a request', () => {
  assert(isConversationStatement('河畔书屋替我寄卖旧书只收一成，月底结清。'));
  for (const s of [
    '请替我寄卖旧书收一成。',
    '助手帮我卖掉相册扣三元。',
    '榕树店替我卖杂志抽两成，请你转账。',
  ])
    assert(!isConversationStatement(s));
});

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
