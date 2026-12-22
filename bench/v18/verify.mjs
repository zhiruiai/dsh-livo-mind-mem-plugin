import assert from 'node:assert/strict';
import { checkTrial } from '../v17/verify.mjs';
import './dsh/verify.mjs';

const { data, lock, disagreements, differences } = checkTrial(import.meta.url);
assert.equal(data.incident.superseded.archiveSha256, lock.supersededBeforeEvaluation.artifact);
assert.equal(data.incident.superseded.tested, false);
assert.deepEqual(disagreements, []);
assert.deepEqual(differences, []);
const answerable = data.cases.filter((r) => r.category !== 'abstention');
const both = answerable.filter((r) =>
  r.gold.relevantPositions.every((i) => r.candidate.evidence.includes(r.text[i - 1])),
);
const exact = both.filter(
  (r) => r.text.filter((s) => r.candidate.evidence.includes(s)).length === 2,
);
assert.equal(both.length, 11);
assert.equal(exact.length, 8);
assert.equal(both.filter((r) => r.candidate.ok).length, 10);
console.log('RC13 answerable questions', { both: both.length, onlyThese: exact.length });
