// Re-run the fixed synthetic corpus with the current build and a local encoder.
// Losing one previously visible premise fails even when total recall improves.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { responseContext } from '../lib/harness/recall-context.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';

const [file, models = 'dist/bench-models'] = process.argv.slice(2);
assert(file, 'node scripts/check-archive-recall.mjs regression.json [BGE_DIRECTORY]');
const input = await readFile(file);
assert.equal(
  createHash('sha256').update(input).digest('hex'),
  'f6d40bacc8dbd45470abdef9b76f1e102372b19a8858e82be265e4e9b4137293',
);
const data = JSON.parse(input);
const server = spawn(
  process.execPath,
  [resolve(import.meta.dirname, '../bench/embeddings.mjs'), models, '0', '--stable'],
  { windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] },
);

const counts = {
  questions: 0,
  full: 0,
  sources: 0,
  previousFull: 0,
  previousSources: 0,
  selectors: 0,
};
const failures = [];
const network = globalThis.fetch;
try {
  const [startup] = await Promise.race([once(server.stdout, 'data'), once(server, 'exit')]);
  const port = /BGE ready on (\d+)/.exec(String(startup))?.[1];
  assert(port, 'Local BGE failed to start');
  const semantic = {
    url: 'http://127.0.0.1:' + port + '/v1/embeddings',
    model: 'bge-small-zh-v1.5',
  };
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), semantic.url);
    try {
      const res = await network(url, { ...init, redirect: 'error' });
      assert(res.ok);
      return res;
    } catch (e) {
      failures.push('encoder: ' + e.name);
      throw e;
    }
  };
  const encode = async (input) =>
    (
      await (
        await fetch(semantic.url, {
          method: 'POST',
          body: JSON.stringify({ model: semantic.model, input }),
        })
      ).json()
    ).data[0].embedding;
  const example = data[0].questions[0].query;
  assert.deepEqual(await encode([example]), await encode([example, data[0].history[0].text]));
  for (const { history, questions } of data) {
    const engine = new MemoryEngine(':memory:');
    const scope = { role: 'main', subject: 'me', speaker: 'me', audience: ['me'], at: Date.now() };
    const first = new Map();
    try {
      for (const [i, h] of history.entries()) {
        const row = { ...scope, ...h, at: scope.at - history.length + i };
        engine.write({ ...row, captureEpisodes: 'conversation', facts: engine.extractFacts(row) });
      }
      for (const order of [questions, questions.toReversed()]) {
        for (const { id, query: text, sources, baseline, required } of order) {
          let calls = 0;
          const llm = {
            async *stream() {
              calls++;
              throw new Error('Offline selector');
            },
          };
          const { result, plan, states } = await selectMemory({
            engine,
            read: { ...scope, text },
            semantic,
            llm,
            provider: 'local',
            model: 'fixture',
            privateArchive: true,
            mind: true,
            reasoner: false,
            evidenceSelector: 'adaptive',
            live: true,
          });
          const context = renderMemoryContext(
            responseContext(result, plan, new Set(), states, text),
            text,
          );
          if (first.has(id)) {
            const old = first.get(id);
            if (old.context !== context || old.calls !== calls)
              failures.push(id + ' changed on reverse pass');
            continue;
          }
          first.set(id, { context, calls });
          const hits = sources.map((i) => context.includes(history[i].text));
          if (required.some((hit, i) => hit && !hits[i])) failures.push(id + ' lost evidence');
          counts.questions++;
          counts.selectors += calls;
          counts.full += Number(hits.every(Boolean));
          counts.previousFull += Number(baseline.every(Boolean));
          counts.previousSources += baseline.filter(Boolean).length;
          counts.sources += hits.filter(Boolean).length;
        }
      }
    } finally {
      engine.close();
    }
  }
} finally {
  globalThis.fetch = network;
  server.kill();
}
console.log(JSON.stringify({ ...counts, failures }));
assert.equal(counts.questions, 216);
assert.deepEqual(failures, []);
