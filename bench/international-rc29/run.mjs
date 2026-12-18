import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dataset, fingerprint, work } from './data.mjs';
import { baseURL, model, requested, checkEncoder } from './encoder.mjs';
import { MemoryEngine } from '../../dist/int29/lib/memory/engine.js';
import { factsForWrite, selectMemory } from '../../dist/int29/lib/retrieval/selection.js';
import { responseContext } from '../../dist/int29/lib/harness/recall-context.js';

const [name, arm, start = '0', step = '1'] = process.argv.slice(2);
assert(['mem0', 'dsh'].includes(arm));
assert(Number.isInteger(+step) && Number.isInteger(+start) && +start >= 0 && +step > +start);
process.env.MEM0_DIR = join(work, 'sdk-' + process.pid);
process.env.MEM0_TELEMETRY = 'false';
const version = JSON.parse(
  readFileSync(new URL('../node_modules/mem0ai/package.json', import.meta.url)),
).version;
assert.equal(version, '3.3.1');
if (arm === 'mem0') await import('openai/shims/web');
const { Memory } = arm === 'mem0' ? await import('mem0ai/oss') : {};
const system = arm === 'mem0' ? version : fingerprint(join(work, 'lib'));
const output = join(work, name, arm, system);
const verify = process.env.INT29_VERIFY === '1';
mkdirSync(output, { recursive: true });

async function retrieve(history, questions, at, k, subject) {
  const scope = { role: 'assistant', subject, speaker: subject, audience: [subject] };
  const engine = arm === 'dsh' ? new MemoryEngine(':memory:') : null;
  const mem = engine
    ? null
    : new Memory({
        llm: { provider: 'openai', config: { model: 'unused', apiKey: 'local', baseURL } },
        embedder: {
          provider: 'openai',
          config: { model, apiKey: 'local', baseURL, embeddingDims: 384 },
        },
        vectorStore: { provider: 'memory', config: { dimension: 384, dbPath: ':memory:' } },
        historyDbPath: ':memory:',
      });
  let writes = 0;
  const rows = [];
  const valid = new Set(history.map((t) => t.id));
  const before = requested;
  for (const { id, at, text } of history) {
    if (engine) {
      const input = { ...scope, id, at, text };
      const receipt = engine.write({
        ...input,
        facts: factsForWrite(engine, input, null),
        captureEpisodes: 'conversation',
      });
      writes += Number(receipt.stored > 0);
    } else {
      const receipt = await mem.add([{ role: 'user', content: text }], {
        userId: subject,
        infer: false,
        metadata: { source: id, at },
      });
      assert.equal(receipt.results.length, 1);
      writes++;
    }
  }
  for (const text of questions) {
    let ids;
    if (engine) {
      const { result, plan, states } = await selectMemory({
        engine,
        read: { ...scope, at, text },
        reasoner: false,
        mind: true,
        recent: [],
        semantic: { url: baseURL + '/embeddings', model, timeoutMs: 30000 },
      });
      const data = responseContext(result, plan, new Set(), states, text);
      const evidence = data?.evidence ?? data?.items?.flatMap((item) => item.evidence ?? []) ?? [];
      ids = evidence.slice(0, k).map((e) => e.id);
    } else {
      const { results } = await mem.search(text, { topK: k, filters: { user_id: subject } });
      ids = results.map((r) => r.metadata.source);
    }
    checkEncoder();
    assert(ids.length <= k && ids.every((id) => valid.has(id)));
    rows.push(ids);
  }
  engine?.close();
  if (mem) assert(requested - before >= history.length + questions.length);
  return { writes, rows, embeddings: requested - before };
}
const cases = dataset(name);
for (let index = +start; index < cases.length; index += +step) {
  const path = join(output, index + '.json');
  if (!verify && existsSync(path)) continue;
  const { history, questions, at, k, people } = cases[index];
  const started = Date.now();
  const results = [];
  for (let p = 0; p < people; p++) {
    results.push(
      await retrieve(
        history.filter((t) => t.person === p),
        questions,
        at,
        k,
        'p' + p,
      ),
    );
  }
  if (verify) {
    assert.deepEqual(results, JSON.parse(readFileSync(path)));
  } else {
    const pending = path + '.' + process.pid + '.tmp';
    writeFileSync(pending, JSON.stringify(results));
    renameSync(pending, path);
  }
  console.log(name, arm, index, history.length, questions.length, Date.now() - started);
}
