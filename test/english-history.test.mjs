import assert from 'node:assert/strict';
import test from 'node:test';
import { responseContext } from '../lib/harness/recall-context.js';
import { MemoryEngine } from '../lib/memory/engine.js';
import { factsForWrite, selectMemory } from '../lib/retrieval/selection.js';

const scope = { role: 'scribe', subject: 'Ada', speaker: 'Ada', audience: ['Ada'] };
const day = 86_400_000;

function history(t) {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const scores = new Map();
  // A deterministic embedding endpoint. Only the supplied source text can
  // have a nonzero cosine with the query.
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const { input } = JSON.parse(options.body);
    return Response.json({
      data: input.map((text, index) => {
        const score = scores.get(text) ?? 0;
        return { index, embedding: [score, Math.sqrt(1 - score * score)] };
      }),
    });
  });
  function write(id, at, text, score) {
    const input = { ...scope, id, at, text };
    scores.set(text, score);
    engine.write({
      ...input,
      facts: factsForWrite(engine, input, null),
      captureEpisodes: 'conversation',
    });
  }
  async function recall(text, overrides = {}) {
    scores.set(text, 1);
    const { result, plan, states } = await selectMemory({
      engine,
      read: { ...scope, at: 120 * day, text, ...overrides },
      reasoner: false,
      mind: true,
      semantic: { url: 'http://localhost/embeddings', model: 'fixture' },
    });
    return responseContext(result, plan, new Set(), states, text);
  }
  return { engine, write, recall };
}

test('a personal total can cite two occasions even when a follow-up repeats the first one', async (t) => {
  const { engine, write, recall } = history(t);
  write('spring', day, 'I donated two bird feeders in spring.', 0.87);
  write('summer', 100 * day, 'I donated three bird feeders in summer.', 0.94);
  write('repaint', 100 * day + 1200, 'I painted those three bird feeders blue.', 0.93);
  const query = 'How many bird feeders did I donate in total?';
  const context = await recall(query);
  assert.equal(context.tentative, true);
  assert.deepEqual(
    context.evidence.map((entry) => entry.id),
    ['summer', 'spring'],
  );

  const shared = await recall(query, { audience: ['Ada', 'Guest'] });
  assert.equal(shared?.evidence, undefined);
  engine.forget({ ...scope, id: 'forget-spring', at: 2 * day });
  const after = await recall(query);
  assert.deepEqual(
    after.evidence.map((entry) => entry.id),
    ['summer', 'repaint'],
  );
});

test('matching the time words alone cannot displace a dated follow-up on the requested subject', async (t) => {
  const { write, recall } = history(t);
  write('guitar', day, 'I borrowed a guitar three weeks ago.', 0.77);
  write('order', 100 * day, 'I ordered a clarinet at the music shop.', 0.96);
  write('date', 100 * day + 1200, 'I paid for the clarinet on May 12.', 0.92);
  const context = await recall('How many weeks ago did I order the clarinet?');
  assert.deepEqual(
    context.evidence.map((entry) => entry.id),
    ['order', 'date'],
  );
});
