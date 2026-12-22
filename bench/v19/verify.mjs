// The previous trials register their original utterances before this one.
import '../v18/verify.mjs';
import { auditShared } from '../v14/verify.mjs';
import './dsh/verify.mjs';
import { verifyCost } from './control/verify.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const read = (name) => JSON.parse(readFileSync(new URL(name + '.json', import.meta.url)));
const lock = read('lock');
const pinned = lock.sha256;
const data = read('dsh/stress');
const { protocol, cases, history, sensitivity } = data;
const sha = (s) => createHash('sha256').update(s).digest('hex');

// The transcript verifier recomputes public hashes, per-call usage and scores.
// The SDK log digests refer to private originals and can only be cross-checked.
assert.equal(data.candidate.version, lock.version);
assert.equal(data.candidate.archiveSha256, pinned.artifact);
assert.equal(data.incident.superseded.archiveSha256, lock.supersededBeforeEvaluation.artifact);
assert.notEqual(pinned.artifact, lock.supersededBeforeEvaluation.artifact);
assert.equal(data.incident.superseded.tested, false);
assert.equal(protocol.historySha256, pinned.history);
assert.equal(protocol.casesSha256, pinned.inputs);
assert.equal(protocol.goldSha256, pinned.gold);
assert.equal(protocol.fingerprints['public/score.mjs'], pinned.scorer);
assert.equal(pinned.scorer, read('../v18/lock').sha256.scorer);
for (const key of ['protocol', 'rawRetrieval', 'inferRetrieval'])
  assert.equal(data.locks[key], pinned[key]);
assert.equal(data.rawBaseline, pinned.rawBaselines);
assert.equal(sha(JSON.stringify(sensitivity.registration, null, 2) + '\n'), pinned.sensitivity);
assert.deepEqual(protocol.categoryCounts, lock.categories);
assert.equal(cases.length, lock.questions);
assert.equal(history.length, lock.records);
assert.equal(data.sessions, lock.records + 3 * lock.questions);
auditShared(
  cases.map((r) => r.query),
  history.map((r) => r.text),
);

const first = read('dsh/review');
const second = read('dsh/second');
assert.equal(first.reviewInputSha256, pinned.blind);
assert.equal(sha(JSON.stringify(first.items)), pinned.firstReview);
assert.equal(sha(JSON.stringify(second)), pinned.secondReview);
const verdicts = (rows) => {
  assert.equal(rows.length, 3 * lock.questions);
  assert(rows.every((r) => typeof r.ok === 'boolean' && r.note.trim()));
  const map = new Map(rows.map((r) => [r.ref, r.ok]));
  assert.equal(map.size, rows.length);
  return map;
};
assert.deepEqual(verdicts(first.items), verdicts(second));
assert.deepEqual(first.reviewedCorrect, { candidate: 23, raw: 28, infer: 17 });
assert.deepEqual(
  first.differences.map(({ key, id }) => [key, id]),
  [
    ['candidate', 'long-01'],
    ['raw', 'long-24'],
  ],
);
console.log('Both blind reviews agree on all 96 responses', first.reviewedCorrect);

const counts = (rows) => ['candidate', 'raw', 'infer'].map((k) => rows[k].correct);
assert.deepEqual(counts(data.totals.all), [22, 27, 17]);
assert.deepEqual(counts(data.totals.answerable), [18, 24, 11]);
assert.deepEqual(counts(data.totals.common), [22, 26, 16]);
assert.equal(sensitivity.affectedSourcePositions.length, 17);
assert.equal(sensitivity.excludedIds.length, 11);
assert.deepEqual(counts(sensitivity.counts), [13, 16, 14]);
assert.equal(data.usage.infer.sdk.extractor.errors, 9);
assert.equal(data.usage.infer.sdk.extractor.finishes.length, 14);
assert.deepEqual(
  cases.filter((r) => !r.candidate.complete).map((r) => r.id),
  ['long-21'],
);
assert.equal(data.usage.candidate.phaseCalls.askPrimary.finishes.length, 1);

// Count offline extraction and host turns separately. Missing usage contributes
// zero here, so the extractor totals are lower bounds.
for (const [group, expected] of [
  ['candidate', [161, 53710, 12056, 93, 1540]],
  ['raw', [32, 10175, 4513, 120, 120]],
  ['infer', [127, 745347, 78348, 212, 1150]],
]) {
  const calls = data.calls.filter((c) => c.group === group);
  const vectors = data.vectorCalls.filter((c) => c.group === group);
  const sum = (list, field) => list.reduce((n, c) => n + (c[field] ?? 0), 0);
  assert.deepEqual(
    [calls.length, sum(calls, 'input'), sum(calls, 'output'), vectors.length, sum(vectors, 'n')],
    expected,
    group,
  );
}
assert.equal(data.usage.candidate.caps['80'].calls, 41);
assert.equal(data.usage.candidate.phaseCalls.askOther.calls, 0);

// Literal coverage applies only to systems that can pass through the originals.
const answerable = cases.filter((r) => r.category !== 'abstention');
assert.equal(answerable.length, lock.answerable);
for (const [key, expected] of [
  ['candidate', [18, 18, 0]],
  ['raw', [25, 24, 0]],
]) {
  const both = answerable.filter((r) =>
    r.gold.relevantPositions.every((n) => r[key].evidence.includes(history[n - 1].text)),
  );
  const hits = both.filter((r) => r[key].ok).length;
  const without = answerable.filter((r) => !both.includes(r) && r[key].ok).length;
  assert.deepEqual([both.length, hits, without], expected, key);
  console.log('RC14 evidence coverage', key, {
    both: both.length,
    hits,
    correctWithoutBoth: without,
  });
}

verifyCost(data, pinned);
