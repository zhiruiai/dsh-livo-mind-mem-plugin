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

async function replay(text, queries, privateArchive = false) {
  const scope = { role: 'helper', subject: 'owner', speaker: 'owner', audience: ['owner'] };
  const engine = new MemoryEngine(':memory:');
  try {
    const at = Date.now() - 1;
    for (const [i, line] of text.entries()) {
      const row = { ...scope, id: 'source' + i, at: at - text.length + i, text: line };
      engine.write({ ...row, captureEpisodes: 'conversation', facts: engine.extractFacts(row) });
    }
    const prompts = [];
    for (const query of queries) {
      const { result, plan, states } = await selectMemory({
        engine,
        read: { ...scope, at, text: query },
        llm: {
          async *stream() {
            throw Error('offline');
          },
        },
        provider: 'local',
        model: 'fixture',
        mind: true,
        privateArchive,
        reasoner: false,
        live: true,
      });
      const context = responseContext(result, plan, new Set(), states, query);
      const prompt = renderMemoryContext(context, query);
      assert([...prompt].length <= 240);
      prompts.push(prompt);
    }
    return prompts;
  } finally {
    engine.close();
  }
}

async function count({ id, query, text, gold }, check = () => {}) {
  assert.equal(new Set(text).size, 4);
  let passed = 0;
  for (const rows of orderings(text)) {
    const [memory] = await replay(rows, [query]);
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
  console.log(
    'RC11 development cases with both records and no distractors',
    full,
    '/',
    24 * rows.length,
  );
}

// The private view can now contain additional evidence. Count exact matches
// separately from coverage of both gold records. No new test data here.
if (process.argv.includes('--rc12')) {
  const file = new URL('../v17/dsh/stress.json', import.meta.url);
  const last = JSON.parse(readFileSync(file)).cases;
  const rows = last.filter((r) => r.category !== 'abstention');
  assert.equal(rows.length, 12);
  let coverage = 0;
  let exact = 0;
  for (const { id, text, query, gold, candidate } of rows) {
    assert.equal(new Set(text).size, 4);
    let found = 0;
    let precise = 0;
    for (const order of orderings(text)) {
      const [prompt] = await replay(order, [query], true);
      if (id === 'fresh-04') assert(prompt.includes('15:25 − 14:50) = 35分钟'));
      if (id === 'fresh-11') assert(prompt.includes('09:08 + (4 − 1) × 16分钟 = 09:56'));
      if (!gold.relevantPositions.every((i) => prompt.includes(text[i - 1]))) continue;
      found++;
      if (text.filter((s) => prompt.includes(s)).length === 2) precise++;
    }
    if (!candidate.ok) assert.equal(found, 24, id);
    console.log(id, 'both', found, 'only these two', precise);
    coverage += found;
    exact += precise;
  }
  assert(coverage >= 264 && exact >= 192);
  console.log('RC12 history, 288 orders', { coverage, exact });

  // The same queries in a single, noisy personal archive. Mixing old
  // fictional histories changes the context, so this only checks retrieval.
  const middle = JSON.parse(readFileSync(new URL('./dsh/stress.json', import.meta.url))).cases;
  const archive = [...cases, ...middle, ...last].flatMap((r) => r.text);
  assert.equal(archive.length, 160);
  for (const order of [archive, archive.toReversed()]) {
    const prompts = await replay(
      order,
      rows.map((r) => r.query),
      true,
    );
    const both = rows.filter(({ text, gold }, i) =>
      gold.relevantPositions.every((n) => prompts[i].includes(text[n - 1])),
    );
    const crossCase = rows.filter(({ text }, i) =>
      archive.some((s) => !text.includes(s) && prompts[i].includes(s)),
    );
    console.log(
      '160 writes',
      order === archive ? 'forward' : 'reverse',
      'both',
      both.length,
      'other cases',
      crossCase.length,
    );
    assert(both.length >= 4);
    assert.equal(crossCase.length, 0);
  }
}
