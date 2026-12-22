import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { verifyTrial } from '../v16/verify.mjs';
import './dsh/verify.mjs';

checkTrial(import.meta.url);

export function checkTrial(url) {
  const read = (file) => readFileSync(new URL(file, url));
  const lock = JSON.parse(read('lock.json'));
  const data = JSON.parse(read('dsh/stress.json'));
  verifyTrial(data, lock, read('dsh/score.mjs'));
  assert.notEqual(lock.sha256.artifact, lock.supersededBeforeEvaluation.artifact);
  assert.equal(lock.sha256.scorer, JSON.parse(read('../v16/lock.json')).sha256.scorer);
  const first = JSON.parse(read('dsh/review.json'));
  const second = JSON.parse(read('dsh/second.json'));
  const digest = (rows) => createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  assert.equal(digest(first.items), lock.sha256.firstReview);
  assert.equal(digest(second), lock.sha256.secondReview);
  assert.equal(first.reviewInputSha256, lock.sha256.blind);
  const byRef = new Map(second.map((row) => [row.ref, row]));
  assert.equal(second.length, 48);
  assert.equal(byRef.size, 48);
  assert(second.every((r) => typeof r.ok === 'boolean' && r.note));
  const disagreements = first.items.filter((t) => byRef.get(t.ref).ok !== t.ok);
  console.log(
    'Independent review disagreements',
    disagreements.map((t) => t.ref),
  );
  for (const group of ['candidate', 'raw', 'infer']) {
    const records = first.mapping.filter((r) => r.group === group);
    assert.equal(records.length, 16);
    assert(records.every((r) => r.hostComplete || !byRef.get(r.ref).ok));
    console.log(group, 'second review', records.filter((r) => byRef.get(r.ref).ok).length);
  }
  return { data, lock, disagreements, differences: first.differences };
}
