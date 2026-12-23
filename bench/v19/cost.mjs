// Replay public RC13 then RC12 writes or one shared archive. One private SQLite
// archive, fresh session per note, no network or host answer generation.
// node bench/v19/cost.mjs [directory containing lib] [--field] [--rc15|--rc16]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const checkout = process.argv.slice(2).find((s) => !s.startsWith('--'));
const archive = process.argv.includes('--rc16')
  ? 'v21'
  : process.argv.includes('--rc15')
    ? 'v20'
    : null;
const root = checkout ?? '.';
const { apply } = await import(pathToFileURL(resolve(root, 'lib/harness/plugin.js')));
const inputs = (name) => {
  const path = new URL('../' + name + '/dsh/stress.json', import.meta.url);
  const trial = JSON.parse(readFileSync(path));
  const rows = archive ? trial.history.map((r) => r.text) : trial.cases.flatMap((r) => r.text);
  assert.equal(rows.length, archive ? 88 : 64);
  return rows;
};
const hooks = new Map(),
  dispose = [];
const counts = { selector: 0, behavior: 0, topics: 0, embeddings: 0, embeddingInputs: 0 };
globalThis.fetch = async (_, { body }) => {
  const { input } = JSON.parse(body);
  counts.embeddings++;
  counts.embeddingInputs += input.length;
  return Response.json({ data: input.map((_, index) => ({ index, embedding: [1, 0] })) });
};
// Bound responses make the model branches deterministic. Count actual API
// requests, not tokens, billing amounts, or the quality of generated answers.
const llm = {
  async *stream({ maxTokens }) {
    const kind = { 80: 'selector', 8: 'behavior', 500: 'topics' }[maxTokens] ?? 'unknown';
    counts[kind] = (counts[kind] ?? 0) + 1;
    const text =
      kind === 'topics'
        ? '{"topics":[]}'
        : kind === 'behavior'
          ? '0'
          : '{"intent":"skip","ids":[]}';
    yield { type: 'block-end', index: 0, block: { type: 'text', text } };
    yield { type: 'finish', reason: { kind: 'stop' } };
  },
};
apply(
  {
    effect: (init) => dispose.push(init()),
    on: (key, fn) => hooks.set(key, fn),
    inject() {},
    get: (key) => (key === 'llm' ? llm : undefined),
  },
  {
    userId: 'fixture',
    dbPath: ':memory:',
    mind: true,
    reasoner: false,
    captureEpisodes: 'conversation',
    speakerWriteReceipts: true,
    extractiveRecall: true,
    semantic: { url: 'http://127.0.0.1:1/embeddings', model: 'fixture' },
  },
);
const modelSelection = { provider: 'local', model: 'fixture' };
const start = Date.now() - 1000;
async function write(text, i) {
  const session = { id: 'session-' + i, header: { cwd: 'fixed-scope' } };
  const data = {
    id: 'm' + i,
    role: 'user',
    source: { kind: 'user' },
    content: [{ type: 'text', text }],
  };
  const step = await hooks.get('agent/pre-step')(
    { agent: { session }, signal: new AbortController().signal, modelSelection },
    async () => ({ kind: 'enter', messages: [data] }),
  );
  assert.equal(step.messages.at(-1), data);
  hooks.get('session/event')(session, { type: 'user/message', data, time: start + i });
  await setImmediate();
}
try {
  if (process.argv.includes('--field')) await write('memory set fixture=blue', -1);
  let writes = 0;
  for (const name of archive ? [archive] : ['v18', 'v17']) {
    for (const text of inputs(name)) await write(text, ++writes);
    assert(!counts.unknown);
    console.log(JSON.stringify({ writes, ...counts }));
  }
  if (!checkout && !process.argv.includes('--field')) {
    const [calls, batches, items] =
      archive === 'v21' ? [27, 66, 985] : archive ? [30, 64, 679] : [21, 50, 865];
    assert(counts.selector + counts.behavior + counts.topics <= calls);
    assert(counts.embeddings <= batches && counts.embeddingInputs <= items);
  }
} finally {
  dispose.reverse().forEach((f) => f());
}
