import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { archiveReading } from '../lib/retrieval/active-recall.js';

test('archive ranking withholds sources that expire while embedding the question', async (t) => {
  const engine = new MemoryEngine(':memory:', { observationDays: 1 });
  t.after(() => engine.close());
  const scope = { role: 'helper', subject: 'me', speaker: 'me', audience: ['me'] };
  const now = Date.now();
  let clock = now;
  t.mock.method(Date, 'now', () => clock);
  const rows = [
    '周四茶艺课主持人把蓝色茶壶借给我。',
    '周四海洋社的主持人是关欣。',
    '周四茶艺课的主持人是薛文。',
    ...Array.from({ length: 12 }, (_, i) => '第' + i + '家店出售雨衣。'),
  ];
  for (const [i, text] of rows.entries())
    engine.write({
      ...scope,
      id: 'r' + i,
      text,
      facts: [],
      captureEpisodes: 'conversation',
      at: i === 0 ? now - 86400000 + 500 : now - 20 + i,
    });
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (_, { body }) => {
    const { input } = JSON.parse(body);
    sent.push(input);
    clock += 1000;
    return Response.json({ data: input.map((_, index) => ({ index, embedding: [1, 0] })) });
  });
  const read = { ...scope, at: now, text: '周四茶艺课上谁把蓝色茶壶借给我？' };
  const semantic = { url: 'http://fixture.invalid', model: 'fixed', persistObservations: true };
  const result = await archiveReading(
    { engine, read, semantic, live: true, revision: engine.revision() },
    true,
  );
  assert.deepEqual(sent, [[read.text]]);
  assert.equal(result?.resolve(), null);
});
