// Stress-test retrieval only, on already published RC10 questions.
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

const file = new URL('../v15/dsh/interference.json', import.meta.url);
const { cases } = JSON.parse(readFileSync(file));
assert.equal(cases.length, 8);
for (const { id, query, text, gold } of cases) {
  assert.equal(new Set(text).size, 4);
  let passed = 0;
  for (const rows of orderings(text)) {
    const memory = await recall(rows, query);
    if (text.every((s, i) => memory.includes(s) === gold.relevantPositions.includes(i + 1)))
      passed++;
  }
  assert.equal(passed, 24, id + ' should contain only the two relevant original records');
  console.log(id, passed + '/24');
}
