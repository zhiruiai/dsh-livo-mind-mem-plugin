import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const results = new URL('./compat-0112/', import.meta.url);
const read = async name => JSON.parse(await readFile(new URL(name, results), 'utf8'));
const rows = await read('final-rows.json');
const published = await read('paired.json');
const groups = Map.groupBy(rows, row => row.group);
const pooled = 'pooled_stratified';
assert(!groups.has(pooled));
groups.set(pooled, rows);
assert.deepEqual([...groups.keys()].sort(), Object.keys(published).sort());

const unique = new Set(rows.map(row => JSON.stringify([row.group, row.id])));
assert.equal(unique.size, rows.length, 'duplicate group and question ID');
const table = [];
for (const [group, questions] of groups) {
  for (const metric of ['r1', 'r2', 'qa']) {
    const counts = {n: 0, dsh: 0, mem0: 0, win: 0, loss: 0, tie: 0};
    for (const {id, dsh, mem0} of questions) {
      const left = dsh[metric], right = mem0[metric];
      if (metric === 'qa' && left === undefined && right === undefined) continue;
      assert([0, 1].includes(left) && [0, 1].includes(right), `${group}/${id}: incomplete ${metric} pair`);
      counts.n++;
      counts.dsh += left;
      counts.mem0 += right;
      if (left > right) counts.win++;
      else if (left < right) counts.loss++;
      else counts.tie++;
    }
    for (const [name, value] of Object.entries(counts)) {
      assert.equal(value, published[group][metric][name], `${group}/${metric}/${name}`);
    }
    table.push({group, metric, ...counts});
  }
}
console.table(table);
