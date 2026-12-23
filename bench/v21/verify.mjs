// Earlier suites register their normalized questions and statements in order.
import '../v20/verify.mjs';
import { compareWrites } from '../v19/control/verify.mjs';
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
const prior = read('../v20/dsh/stress').protocol;
const sha = (rows) => createHash('sha256').update(JSON.stringify(rows)).digest('hex');

// The transcript verifier recomputes public hashes, usage, scores and pairings.
// The raw SDK logs and local checkpoint are private. Check their commitments.
assert.equal(data.candidate.version, lock.version);
assert.equal(data.candidate.archiveSha256, pinned.artifact);
assert.equal(protocol.previousProtocol, read('../v20/lock').sha256.protocol);
assert.equal(protocol.historySha256, pinned.history);
assert.equal(protocol.casesSha256, pinned.inputs);
assert.equal(protocol.goldSha256, pinned.gold);
assert.equal(protocol.fingerprints['public/score.mjs'], pinned.scorer);
for (const key of ['protocol', 'rawRetrieval', 'inferRetrieval'])
  assert.equal(data.locks[key], pinned[key]);
assert.equal(data.rawBaseline, pinned.rawBaselines);
const recovery = data.incident.recovery;
const digest = (record) =>
  createHash('sha256')
    .update(JSON.stringify(record, null, 2) + '\n')
    .digest('hex');
const manifest = read('resume');
assert.equal(
  createHash('sha256')
    .update(
      readFileSync(new URL('dsh/stress.json', import.meta.url), 'utf8').replaceAll('\r\n', '\n'),
    )
    .digest('hex'),
  pinned.publicTranscript,
);
assert.equal(digest(manifest), pinned.resume);
assert.equal(manifest.recovery, pinned.restore);
assert.equal(manifest.checkpoint.sha256, pinned.snapshot);
assert.equal(manifest.previousLog, pinned.hostPrefix);
assert.equal(manifest.next, cases[manifest.questions].id);
assert.equal(manifest.priorReaderCalls, 138);
assert.equal(recovery.manifestSha256, pinned.resume);
assert.equal(recovery.scriptSha256, pinned.restore);
assert.equal(recovery.previousLog, pinned.hostPrefix);
assert.equal(recovery.checkpoint.sha256, pinned.snapshot);
assert.deepEqual([recovery.writes, recovery.questions, recovery.remaining], [88, 12, 20]);
for (const field of [
  'cli',
  'reader',
  'readerConfig',
  'plugin',
  'mem0',
  'model',
  'embeddings',
  'embeddingSha256',
  'shortAnswerInstruction',
  'compact',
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
assert.deepEqual(verdicts(first.items), new Map(first.mapping.map((r) => [r.ref, r.ok])));
assert.deepEqual(first.reviewedCorrect, { candidate: 23, raw: 27, infer: 14 });
assert.deepEqual(first.differences, []);
console.log('Both blind reviews agree with all 96 first-answer grades', first.reviewedCorrect);

const groups = ['candidate', 'raw', 'infer'];
const counts = (rows) => groups.map((k) => rows[k].correct);
assert.deepEqual(counts(data.totals.all), [23, 27, 14]);
assert.deepEqual(counts(data.totals.answerable), [17, 23, 8]);
assert.deepEqual(counts(data.totals.common), [22, 26, 13]);
for (const [category, expected] of [
  ['quantity', [8, 12, 4]],
  ['time', [7, 7, 1]],
  ['people', [2, 4, 3]],
  ['abstention', [6, 4, 6]],
]) {
  const rows = cases.filter((r) => r.category === category);
  assert.deepEqual(
    groups.map((k) => rows.filter((r) => r[k].ok).length),
    expected,
    category,
  );
}
assert.deepEqual(sensitivity.affectedSourcePositions, [6, 15, 22, 28, 62]);
assert.deepEqual(sensitivity.excludedIds, ['long-03', 'long-10', 'long-12']);
assert.deepEqual(counts(sensitivity.counts), [21, 24, 14]);
assert.deepEqual(counts(sensitivity.answerable), [15, 20, 8]);
assert.equal(data.usage.infer.sdk.extractor.errors, 0);
assert.equal(data.usage.infer.sdk.extractor.finishes.length, 5);
const results = cases.map((r) => r.infer.results);
assert.equal(results.flat().length, 128);
assert.equal(results.flat().filter((s) => !/\p{Script=Han}/u.test(s)).length, 2);
assert.equal(results.filter((items) => new Set(items).size < items.length).length, 7);
assert.deepEqual(
  groups.flatMap((k) => cases.filter((r) => !r[k].complete).map((r) => [k, r.id, r[k].finish])),
  [
    ['raw', 'long-24', 'length'],
    ['infer', 'long-02', 'length'],
  ],
);
assert(data.candidateWrites.every((w) => w.status === 'completed'));
assert.equal(data.usage.candidate.phaseCalls.write.calls, 123);
assert.equal(data.usage.candidate.phaseCalls.askOther.calls, 6);
for (const [group, expected] of [
  ['candidate', [161, 54683, 8450, 117, 1929]],
  ['raw', [32, 10569, 6343, 120, 120]],
  ['infer', [120, 766909, 56499, 232, 1036]],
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

// Exact substrings are meaningful for the two verbatim paths only.
const answerable = cases.filter((r) => r.category !== 'abstention');
assert.equal(answerable.length, lock.answerable);
for (const [key, missing, wrongWithBoth] of [
  [
    'candidate',
    ['long-02', 'long-03', 'long-05', 'long-13', 'long-19', 'long-29', 'long-31'],
    ['long-04', 'long-09'],
  ],
  ['raw', ['long-19'], ['long-05', 'long-07']],
]) {
  const both = answerable.filter((r) =>
    r.gold.relevantPositions.every((i) => r[key].evidence.includes(history[i - 1].text)),
  );
  const other = answerable.filter((r) => !both.includes(r));
  assert.deepEqual(
    other.map((r) => r.id),
    missing,
    key,
  );
  assert(other.every((r) => !r[key].ok));
  const errors = both.filter((r) => !r[key].ok);
  assert.deepEqual(
    errors.map((r) => r.id),
    wrongWithBoth,
    key,
  );
  console.log('RC16 evidence coverage', key, {
    both: both.length,
    hits: both.length - errors.length,
    missing,
    wrongWithBoth,
  });
}

// Separate write-only run after both answer reviews were locked.
const control = read('control/writes');
assert.equal(control.control, '1.1.0-rc.15');
assert.equal(control.protocol.archive, pinned.controlArtifact);
assert.equal(control.protocol.archive, read('../v20/lock').sha256.artifact);
assert.equal(digest(control.protocol), pinned.controlProtocol);
assert.equal(digest(control), pinned.controlWrites);
const pair = compareWrites(control, data);
for (const run of [pair.prior, pair.current]) {
  assert.equal(run.primary.calls, 88);
  assert.equal(run.all.calls, run.primary.calls + run.other.calls);
}
const writes = (r) => [
  r.completed,
  r.all.calls,
  r.other.calls,
  r.all.input,
  r.all.output,
  r.primary.truncated,
  r.vectors.calls,
  r.vectors.texts,
  r.vectors.tokens,
  r.all.errors,
  r.all.missing,
  r.vectors.errors,
];
assert.deepEqual(writes(pair.prior), [85, 121, 33, 40937, 8692, 3, 77, 1005, 33842, 0, 0, 0]);
assert.deepEqual(writes(pair.current), [88, 123, 35, 40871, 5558, 0, 75, 1002, 33742, 0, 0, 0]);
console.log(
  '88 DSH writes, total calls',
  pair.prior.all.calls,
  '->',
  pair.current.all.calls,
  'and output tokens',
  pair.prior.all.output,
  '->',
  pair.current.all.output,
);
