// Earlier suites register their normalized questions and statements in order.
import '../v19/verify.mjs';
import { auditShared } from '../v14/verify.mjs';
import './dsh/verify.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const read = (name) => JSON.parse(readFileSync(new URL(name + '.json', import.meta.url)));
const lock = read('lock');
const pinned = lock.sha256;
const data = read('dsh/stress');
const { protocol, cases, history, sensitivity } = data;
const prior = read('../v19/dsh/stress').protocol;
const sha = (rows) => createHash('sha256').update(JSON.stringify(rows)).digest('hex');

// The transcript verifier recomputes public hashes, usage, scores and pairings.
// Private SDK logs can only be cross-checked against the earlier commitments.
assert.equal(data.candidate.version, lock.version);
assert.equal(data.candidate.archiveSha256, pinned.artifact);
assert.equal(protocol.previousProtocol, read('../v19/lock').sha256.protocol);
assert.equal(protocol.historySha256, pinned.history);
assert.equal(protocol.casesSha256, pinned.inputs);
assert.equal(protocol.goldSha256, pinned.gold);
assert.equal(protocol.fingerprints['public/score.mjs'], pinned.scorer);
for (const key of ['protocol', 'rawRetrieval', 'inferRetrieval'])
  assert.equal(data.locks[key], pinned[key]);
assert.equal(data.rawBaseline, pinned.rawBaselines);
for (const field of [
  'cli',
  'reader',
  'readerConfig',
  'plugin',
  'mem0',
  'model',
  'embeddingSha256',
  'shortAnswerInstruction',
])
  assert.deepEqual(protocol[field], prior[field], field);
for (const path of ['run.mjs', 'driver.mjs', 'extract.mjs', 'embeddings.mjs', 'public/score.mjs']) {
  assert.match(protocol.fingerprints[path], /^[a-f0-9]{64}$/u);
  assert.equal(protocol.fingerprints[path], prior.fingerprints[path], path);
}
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
assert.equal(sha(first.items), pinned.firstReview);
assert.equal(sha(second), pinned.secondReview);
const verdicts = (rows) => {
  assert.equal(rows.length, 3 * lock.questions);
  assert(rows.every((r) => typeof r.ok === 'boolean' && r.note.trim()));
  const map = new Map(rows.map((r) => [r.ref, r.ok]));
  assert.equal(map.size, rows.length);
  return map;
};
assert.deepEqual(verdicts(first.items), verdicts(second));
assert.deepEqual(first.reviewedCorrect, { candidate: 24, raw: 25, infer: 5 });
assert.deepEqual(
  first.differences.map(({ key, id }) => [key, id]),
  [
    ['raw', 'long-17'],
    ['candidate', 'long-20'],
    ['raw', 'long-23'],
    ['candidate', 'long-27'],
    ['raw', 'long-31'],
  ],
);
console.log('Both blind reviews agree on all 96 responses', first.reviewedCorrect);

const groups = ['candidate', 'raw', 'infer'];
const counts = (rows) => groups.map((k) => rows[k].correct);
assert.deepEqual(counts(data.totals.all), [22, 22, 5]);
assert.deepEqual(counts(data.totals.answerable), [19, 16, 0]);
assert.deepEqual(counts(data.totals.common), [22, 21, 4]);
assert.equal(sensitivity.rule, protocol.compact.sensitivity);
assert.equal(sensitivity.affectedSourcePositions.length, 10);
assert.equal(sensitivity.excludedIds.length, 6);
assert.deepEqual(counts(sensitivity.counts), [18, 18, 4]);
assert.deepEqual(counts(sensitivity.answerable), [16, 13, 0]);
assert.equal(data.usage.infer.sdk.extractor.errors, 0);
assert.equal(data.usage.infer.sdk.extractor.finishes.length, 10);
const results = cases.map((r) => r.infer.results);
assert.equal(results.flat().length, 128);
assert.equal(results.flat().filter((s) => !/\p{Script=Han}/u.test(s)).length, 65);
assert.equal(results.filter((items) => new Set(items).size < items.length).length, 13);
assert.deepEqual(
  cases.filter((r) => !r.candidate.complete).map((r) => r.id),
  ['long-08', 'long-13', 'long-31'],
);
assert.deepEqual(
  data.candidateWrites.flatMap((r, i) => (r.status === 'completed' ? [] : [i + 1])),
  [29],
);
assert(cases.find((r) => r.id === 'long-25').candidate.evidence.includes(history[28].text));
assert.equal(data.usage.candidate.phaseCalls.askPrimary.finishes.length, 3);
assert.equal(data.usage.candidate.phaseCalls.write.calls, 128);
assert.equal(data.usage.candidate.phaseCalls.write.finishes.length, 1);
assert.equal(data.usage.candidate.phaseCalls.askOther.calls, 1);
for (const [group, expected] of [
  ['candidate', [161, 56257, 17807, 112, 1523]],
  ['raw', [32, 10441, 4738, 120, 120]],
  ['infer', [120, 763209, 69173, 248, 1443]],
]) {
  const calls = data.calls.filter((c) => c.group === group);
  const vectors = data.vectorCalls.filter((c) => c.group === group);
  const sum = (list, field) => list.reduce((n, c) => n + c[field], 0);
  assert.deepEqual(
    [calls.length, sum(calls, 'input'), sum(calls, 'output'), vectors.length, sum(vectors, 'n')],
    expected,
    group,
  );
}

// The extraction model rewrites the originals, so literal coverage does not
// measure its recall. Use the same exact-substring test as the previous trial.
const answerable = cases.filter((r) => r.category !== 'abstention');
assert.equal(answerable.length, lock.answerable);
for (const [key, expected] of [
  ['candidate', [21, 19, 0]],
  ['raw', [24, 16, 0]],
]) {
  const both = answerable.filter((r) =>
    r.gold.relevantPositions.every((i) => r[key].evidence.includes(history[i - 1].text)),
  );
  const hits = both.filter((r) => r[key].ok).length;
  const without = answerable.filter((r) => !both.includes(r) && r[key].ok).length;
  assert.deepEqual([both.length, hits, without], expected, key);
  console.log('RC15 evidence coverage', key, {
    both: both.length,
    hits,
    correctWithoutBoth: without,
  });
}
