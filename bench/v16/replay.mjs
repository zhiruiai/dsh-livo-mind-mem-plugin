// Stress-test retrieval only, on already published questions.
// The selector is deliberately unavailable. No embeddings, DSH, or answer model.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MemoryEngine } from '../../lib/memory/engine.js';
import { selectMemory } from '../../lib/retrieval/selection.js';
import { responseContext } from '../../lib/harness/recall-context.js';
import { renderMemoryContext } from '../../lib/answer/presentation.js';

function* orderings(rows) {
  if (!rows.length) yield [];
  for (const row of rows)
    for (const rest of orderings(rows.filter((other) => other !== row))) yield [row, ...rest];
}

async function recall(text, query) {
  const scope = { role: 'helper', subject: 'owner', speaker: 'owner', audience: ['owner'] };
  const engine = new MemoryEngine(':memory:');
  try {
    const at = Date.now() - 1;
    for (const [i, line] of text.entries()) {
      const row = { ...scope, id: 'source' + i, at: at - text.length + i, text: line };
      engine.write({ ...row, captureEpisodes: 'conversation', facts: engine.extractFacts(row) });
    }
    const { result, plan, states } = await selectMemory({
      engine,
      read: { ...scope, at, text: query },
      llm: { async *stream() { throw Error('offline'); } },
      provider: 'local',
      model: 'fixture',
      mind: true,
      reasoner: false,
      live: true,
    });
    const context = responseContext(result, plan, new Set(), states, query);
    return renderMemoryContext(context, query);
  } finally {
    engine.close();
  }
}

async function count({ id, query, text, gold }, check = () => {}) {
  assert.equal(new Set(text).size, 4);
  let passed = 0;
  for (const rows of orderings(text)) {
    const memory = await recall(rows, query);
    check(memory);
    if (text.every((s, i) => memory.includes(s) === gold.relevantPositions.includes(i + 1)))
      passed++;
  }
  console.log(id, passed + '/24');
  return passed;
}

const file = new URL('../v15/dsh/interference.json', import.meta.url);
const { cases } = JSON.parse(readFileSync(file));
assert.equal(cases.length, 8);
for (const row of cases) {
  assert.equal(await count(row), 24, row.id + ' should contain only the two relevant originals');
}

// Report every answerable RC11 case. Only the three previous errors are
// regression checks. The remaining cases can still require a working model.
if (process.argv.includes('--rc11')) {
  const records = JSON.parse(readFileSync(new URL('./dsh/stress.json', import.meta.url))).cases;
  const rows = records.filter((r) => r.category !== 'abstention');
  assert.equal(rows.length, 12);
  let full = 0;
  for (const row of rows) {
    const passed = await count(row, (memory) => {
      if (row.id === 'cross-07') assert(memory.includes('15:15 + 35分钟 = 15:50'));
      if (row.id === 'cross-09') assert(memory.includes('07:24 − 06:58 = 26分钟'));
    });
    if (!row.candidate.ok) assert.equal(passed, 24, row.id);
    full += passed;
  }
  console.log('RC11 development cases with both records and no distractors', full, '/', 24 * rows.length);
}
