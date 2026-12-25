// Read verified DSH score files. Do not let an aggregate gain hide a decline
// in one task or on one test set. Keep the two independent grades separate.
// node scripts/check-paired-answers.mjs <native24.score.json> [...] [--gate]
// Use disjoint holdouts from the same builds. The optional gate requires
// no category loss vs previous and a strict lead vs Mem0 in each panel.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const files = args.filter((x) => x !== '--gate');
assert(files.length, 'Expected one or more native24.score.json files');
const seen = new Set();
const tasks = ['link', 'math'];
const arms = ['previous', 'economy', 'mem0'];

function compare(rows, second) {
  const ids = (p) => rows.filter((r) => p(second ? r.second : r)).map((r) => r.id);
  const counts = Object.fromEntries(arms.map((arm) => [arm, ids((r) => r[arm]).length]));
  return {
    n: rows.length,
    ...counts,
    gained: ids((r) => r.economy && !r.previous),
    lost: ids((r) => !r.economy && r.previous),
    winsVsMem0: ids((r) => r.economy && !r.mem0),
    lossesVsMem0: ids((r) => !r.economy && r.mem0),
    meetsGoal: counts.economy >= counts.previous && counts.economy > counts.mem0,
  };
}
function inspect(rows) {
  return Object.fromEntries(
    ['total', ...tasks].map((task) => {
      const subset = task === 'total' ? rows : rows.filter((r) => r.category === task);
      assert(subset.length, 'Missing category ' + task);
      return [task, { primary: compare(subset, false), second: compare(subset, true) }];
    }),
  );
}
const sets = files.map((file) => {
  const { rows } = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(rows.length, 24, 'Incomplete batch');
  for (const r of rows) {
    assert(tasks.includes(r.category));
    for (const s of [r.id, r.query]) {
      assert(
        typeof s === 'string' && s.trim() && !seen.has(s.trim()),
        'Empty or repeated question',
      );
      seen.add(s.trim());
    }
    for (const arm of arms) for (const g of [r, r.second]) assert.equal(typeof g?.[arm], 'boolean');
  }
  return rows;
});
const batches = sets.map(inspect);
const combined = inspect(sets.flat());
const pass = batches.every((b) =>
  tasks.every((t) => b[t].primary.meetsGoal && b[t].second.meetsGoal),
);
console.log(JSON.stringify({ pass, batches, combined }, null, 2));
if (args.includes('--gate') && !pass) process.exitCode = 1;
