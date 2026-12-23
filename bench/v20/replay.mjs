// Development replay only. No answering model, no new DSH scores.
// node bench/v20/replay.mjs MODEL_DIR [checkout] [--rc15|--rc16] [--mixed] [--reverse] [--trace]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const checkout = process.argv.slice(3).find((s) => !s.startsWith('--')) ?? '.';
const base = pathToFileURL(resolve(checkout, 'lib') + '/');
const load = (file) => import(new URL(file + '.js', base));
const { MemoryEngine } = await load('memory/engine');
const { selectMemory } = await load('retrieval/selection');
const { responseContext } = await load('harness/recall-context');
const { renderMemoryContext } = await load('answer/presentation');
const rc15 = process.argv.includes('--rc15');
const rc16 = process.argv.includes('--rc16');
assert(!(rc16 && rc15), 'Choose one primary archive');
const latest = rc16 ? 21 : rc15 ? 20 : 19;
const trial = (version) =>
  JSON.parse(readFileSync(new URL('../v' + version + '/dsh/stress.json', import.meta.url)));
const { history, cases } = trial(latest);
if (process.argv.includes('--mixed')) {
  for (let index = latest - 1; index >= 19; index--) {
    const previous = trial(index);
    const start = history.length;
    const prefix = 'rc' + (index - 5) + '-';
    history.push(...previous.history.map((r) => ({ ...r, id: prefix + r.id })));
    for (const row of previous.cases)
      cases.push({
        ...row,
        id: prefix + row.id,
        gold: { ...row.gold, relevantPositions: row.gold.relevantPositions.map((p) => p + start) },
      });
  }
  for (const version of [15, 16, 17, 18]) {
    const name = version === 15 ? 'interference' : 'stress';
    const path = new URL('../v' + version + '/dsh/' + name + '.json', import.meta.url);
    const rows = JSON.parse(readFileSync(path)).cases;
    for (const row of rows) {
      const start = history.length;
      history.push(...row.text.map((text, i) => ({ id: 'prior-' + (start + i), text })));
      cases.push({
        ...row,
        gold: { ...row.gold, relevantPositions: row.gold.relevantPositions.map((p) => start + p) },
      });
    }
  }
  assert.equal(new Set(history.map((r) => r.text)).size, 224 + 88 * (latest - 18));
  assert.equal(new Set(history.map((r) => r.id)).size, history.length);
  assert.equal(new Set(cases.map((r) => r.id)).size, cases.length);
}
const scope = { role: 'helper', subject: 'owner', speaker: 'owner', audience: ['owner'] };
const engine = new MemoryEngine(':memory:');
assert(process.argv[2], 'Give the BGE-small-zh-v1.5 directory with bge.onnx and tokenizer.json');
const service = spawn(
  process.execPath,
  [fileURLToPath(new URL('../embeddings.mjs', import.meta.url)), process.argv[2], '0'],
  {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'inherit'],
  },
);
try {
  const line = await Promise.race([once(service.stdout, 'data'), once(service, 'exit')]);
  const port = /BGE ready on (\d+)/.exec(String(line[0]))?.[1];
  assert(port, 'BGE did not start');
  const semantic = {
    model: 'bge-small-zh-v1.5',
    url: 'http://127.0.0.1:' + port + '/v1/embeddings',
  };
  const at = Date.now();
  const order = process.argv.includes('--reverse') ? history.toReversed() : history;
  for (const [i, { id, text }] of order.entries()) {
    const row = { ...scope, id, text, at: at - history.length + i };
    engine.write({ ...row, captureEpisodes: 'conversation', facts: engine.extractFacts(row) });
  }
  const visible = engine.listObservations({ ...scope, at });
  const unavailable = history
    .filter((r) => !visible.some((x) => x.value === r.text))
    .map((r) => r.id);
  if (!rc16 && !rc15 && !process.argv.includes('--mixed')) assert.deepEqual(unavailable, []);
  else console.log({ visible: visible.length, unavailable });
  let both = 0,
    exact = 0,
    quantity = 0;
  const failures = [];
  const queries = cases.filter((r) => r.category !== 'abstention');
  for (const { id, query, gold, category } of queries) {
    const { result, plan, states } = await selectMemory({
      engine,
      read: { ...scope, text: query, at },
      provider: 'local',
      model: 'fixture',
      semantic,
      mind: true,
      privateArchive: true,
      live: true,
      reasoner: false,
      llm: {
        async *stream() {
          throw Error('offline');
        },
      },
    });
    const prompt = renderMemoryContext(
      responseContext(result, plan, new Set(), states, query),
      query,
    );
    assert([...prompt].length <= 240);
    if (gold.relevantPositions.every((p) => prompt.includes(history[p - 1].text))) {
      both++;
      if (category === 'quantity') quantity++;
      if (history.filter((row) => prompt.includes(row.text)).length === 2) exact++;
    } else failures.push(id);
  }
  console.log({
    records: history.length,
    questions: queries.length,
    both,
    exact,
    quantity,
    totalQuantity: queries.filter((r) => r.category === 'quantity').length,
    failures,
  });
  if (process.argv.includes('--trace')) {
    const { trace } = await import('../v21/trace.mjs');
    await trace({ load, visible, history, queries, semantic, failures });
  }
} finally {
  service.kill();
  engine.close();
}
