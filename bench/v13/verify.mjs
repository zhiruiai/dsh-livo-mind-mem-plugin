import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './dsh/verify.mjs';
import './dsh/verify-sensitivity.mjs';
import './dsh/verify-rc7.mjs';
import './scenes.mjs';

const load = (key) => JSON.parse(readFileSync(new URL(key + '.json', import.meta.url)));
const release = load('dsh/new').archiveSha256;
const questions = new Set();
for (const name of ['new', 'changes']) {
  const prior = load('../v12/rc5/' + name);
  const fresh = load('dsh/' + name);
  const replay = load('dsh/old-' + name);
  assert.deepEqual(replay.protocol, prior.protocol);
  assert.equal(prior.archiveSha256.candidate, release.rc5);
  for (const [i, item] of prior.cases.entries()) {
    const row = replay.cases[i];
    for (const key of ['id', 'text', 'query', 'gold', 'infer', 'raw'])
      assert.deepEqual(row[key], item[key]);
    assert.deepEqual(row.rc5, item.candidate);
  }
  for (const group of [fresh, replay]) {
    assert.deepEqual(group.archiveSha256, release);
    for (const r of group.cases) {
      assert(!questions.has(r.query));
      questions.add(r.query);
    }
  }
}
assert.equal(questions.size, 64);
const summary = load('perltqa/summary'),
  previous = load('../v12/perltqa/summary');
assert.equal(summary.arms.candidate.artifact, release.candidate);
assert.deepEqual(summary.arms.mem0, previous.arms.mem0);
for (const key of [
  'inputs_sha256',
  'gold_sha256',
  'base_protocol_sha256',
  'driver_sha256',
  'score_sha256',
])
  assert.equal(summary[key], previous[key]);
const sections = Object.values(summary.sections);
const sum = (fn) => sections.reduce((n, s) => n + fn(s), 0);
for (const key of ['questions', 'candidate_observed_reference'])
  assert.equal(
    sum((s) => s[key]),
    summary.overall[key],
  );
for (const k of ['hit_at_1', 'hit_at_2']) {
  for (const field of ['candidate', 'mem0', 'candidate_only', 'mem0_only'])
    assert.equal(
      sum((s) => s[k][field]),
      summary.overall[k][field],
    );
  for (const [name, row] of Object.entries(summary.sections)) {
    const pair = row[k];
    assert.equal(row.questions, previous.sections[name].questions);
    assert.equal(pair.mem0, previous.sections[name][k].mem0);
    assert.equal(pair.candidate - pair.candidate_only, pair.mem0 - pair.mem0_only);
    assert.equal(
      pair.delta_pp,
      Number(((100 * (pair.candidate - pair.mem0)) / row.questions).toFixed(3)),
    );
  }
}
console.log('Verified 64 DSH questions and all PerLTQA section totals.');
