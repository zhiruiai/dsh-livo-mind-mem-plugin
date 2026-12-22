// Offline development cases only. Count complete original sentences, not answers.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = pathToFileURL(resolve(process.argv[2] ?? '.', 'lib') + '/');
const load = (file) => import(new URL(file + '.js', root));
const { MemoryEngine } = await load('memory/engine');
const { selectMemory } = await load('retrieval/selection');
const { responseContext } = await load('harness/recall-context');
const { renderMemoryContext } = await load('answer/presentation');

const cases = [15, 16, 17, 18].flatMap((v) => {
  const name = v === 15 ? 'interference' : 'stress';
  return JSON.parse(readFileSync(new URL('../v' + v + '/dsh/' + name + '.json', import.meta.url)))
    .cases;
});
const queries = cases.filter((r) => r.category !== 'abstention');
const history = cases.flatMap((r) => r.text);
assert.equal(queries.length, 42);
assert.equal(new Set(history).size, 224);
const scope = { role: 'helper', speaker: 'owner', subject: 'owner', audience: ['owner'] };
const hash = (seed, s) =>
  createHash('sha256')
    .update(seed + s)
    .digest('hex');
const sort = (seed) => history.toSorted((a, b) => hash(seed, a).localeCompare(hash(seed, b)));

for (const order of [history, history.toReversed(), sort('a'), sort('b')]) {
  const engine = new MemoryEngine(':memory:');
  let both = 0,
    only = 0,
    foreign = 0;
  const failures = [];
  try {
    const at = Date.now();
    for (const [i, text] of order.entries()) {
      const row = { ...scope, text, id: 'source' + i, at: at - order.length + i };
      engine.write({ ...row, captureEpisodes: 'conversation', facts: engine.extractFacts(row) });
    }
    for (const { id, query, text, gold } of queries) {
      const { result, plan, states } = await selectMemory({
        engine,
        read: { ...scope, text: query, at },
        provider: 'local',
        model: 'fixture',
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
      const shown = history.filter((s) => prompt.includes(s));
      if (shown.some((s) => !text.includes(s))) foreign++;
      if (gold.relevantPositions.every((i) => shown.includes(text[i - 1]))) {
        both++;
        if (shown.length === 2) only++;
      } else failures.push(id);
    }
  } finally {
    engine.close();
  }
  console.log('224 writes, 42 questions', { both, only, foreign, failures: failures.join(',') });
  if (!process.argv[2]) {
    assert(both >= 38 && only >= 33, 'archive lost supporting statements');
    assert.equal(foreign, 0, 'unrelated complete statement in prompt');
  }
}
