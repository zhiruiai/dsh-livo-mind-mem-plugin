// Running v15 adds its source records and queries to the novelty check.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { auditNovelty } from '../v15/verify.mjs';
export { auditNovelty };
import './dsh/verify.mjs';

const read = (file) => readFileSync(new URL(file, import.meta.url));
const lock = JSON.parse(read('lock.json'));
const data = JSON.parse(read('dsh/stress.json'));
const review = JSON.parse(read('dsh/review.json'));
const second = JSON.parse(read('dsh/second.json'));
const sha = (s) => createHash('sha256').update(s).digest('hex');
// Both independent reviewers saved JSON with a single trailing Windows newline.
const original = (rows) => sha(JSON.stringify(rows, null, 2) + '\r\n');
assert.equal(original(review.items), 'f149cffad6d88e276fa0fd0d5bfe054b315d47cdc8b04327b7c50407d5c32633');
assert.equal(original(second), '9ba6772234141eaa12348151a469b97fb09a39be0c6487c4d71d1221b91f7c1e');
const grades = (rows) => new Map(rows.map((row) => [row.ref, row.ok]));
assert.equal(grades(second).size, 48);
assert.deepEqual(grades(second), grades(review.items));
console.log('Both independent AI reviews agree on all 48 records.');
assert.equal(data.locks.clarification, lock.sha256.clarification);
assert.equal(data.clarification.generatorSha256, lock.sha256.generator);
verifyTrial(data, lock, read('dsh/score.mjs'));

export function verifyTrial(data, lock, scorer) {
  assert.equal(data.candidate.version, lock.version);
  assert.equal(data.candidate.archiveSha256, lock.sha256.artifact);
  assert.equal(data.protocol.casesSha256, lock.sha256.inputs);
  assert.equal(data.protocol.goldSha256, lock.sha256.gold);
  assert.equal(data.locks.protocol, lock.sha256.protocol);
  assert.equal(data.rawBaseline, lock.sha256.rawBaselines);
  assert.equal(sha(scorer), lock.sha256.scorer);
  assert.equal(data.totals.answerable.n, lock.answerable);
  auditNovelty(data.cases, lock.questions, lock.recordsEach);

  // Did the reader receive both annotated records? This does not score an answer.
  for (const category of ['people', 'time', 'quantity', 'abstention']) {
    const rows = data.cases.filter((r) => r.category === category);
    assert.equal(rows.length, 4);
    const both = rows.filter((r) =>
      r.gold.relevantPositions.every((i) => r.candidate.evidence.includes(r.text[i - 1])),
    );
    console.log(category, 'with both records', both.length, 'of', rows.length);
  }
}
