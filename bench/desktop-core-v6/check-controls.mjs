import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { paired } from './paired.mjs';

const [directory, output] = process.argv.slice(2);
assert.ok(directory && output, 'node check-controls.mjs <reports directory> <new summary.json>');
const local = (name) => readFile(new URL(name + '.json', import.meta.url));
const load = async (name) => JSON.parse(await readFile(join(directory, name + '.json')));
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const protocol = await local('protocol');
const main = JSON.parse(protocol);
const controls = await local('control-protocol');
const lock = JSON.parse(await local('candidate-lock'));
assert.equal(lock.protocolSha256, sha(protocol));
assert.equal(JSON.parse(controls).protocolSha256, sha(protocol));
const inputs = await local('cases');
const key = await local('gold');
assert.equal(sha(inputs), main.casesSha256);
assert.equal(sha(key), main.goldSha256);
const cases = JSON.parse(inputs);
const ids = cases.map((r) => r.id);
const gold = JSON.parse(key);
const candidate = await load('candidate');
const primary = await load('mem0-native');
const original = await load('extraction');
const raw = await load('raw-extraction');
assert.equal(candidate.packageSha256, lock.candidateSha256);
assert.equal(raw.verbatim, true);
assert.equal(original.verbatim, undefined);
for (const extraction of [original, raw]) {
  assert.equal(extraction.version, '3.3.1');
  assert.equal(extraction.casesSha256, sha(inputs));
  assert.deepEqual(
    extraction.rows.map((row) => row.id),
    ids,
  );
}
for (const [i, r] of raw.rows.entries()) {
  assert.deepEqual(r.audit, []);
  if (!r.writeFailed) assert.deepEqual([...r.results].sort(), [...cases[i].text].sort());
}
const summary = [];
for (const [arm, r] of [
  ['candidate', candidate],
  ['mem0', primary],
  ['mem0-full', await load('mem0-full')],
  ['mem0-raw', await load('mem0-raw')],
]) {
  assert.equal(r.arm, arm);
  assert.equal(r.protocolSha256, sha(protocol));
  assert.equal(r.casesSha256, sha(inputs));
  assert.equal(r.budgetProtocolSha256, undefined);
  assert.equal(r.reader, main.model);
  assert.equal(r.cli, main.cli);
  assert.deepEqual(
    r.rows.map((row) => row.id),
    ids,
  );
  assert.equal(r.total, main.cases);
  assert.equal(r.correct, r.rows.filter((row) => row.correct).length);
  assert.equal(r.invalid, r.rows.filter((row) => !/^[ABCD]$/u.test(row.answer)).length);
  const control = arm === 'mem0-full' || arm === 'mem0-raw';
  if (control) assert.equal(r.controlProtocolSha256, sha(controls));
  for (const [i, row] of r.rows.entries()) {
    assert.equal(row.correct, !row.writeFailed && row.answer === gold[row.id]);
    assert.equal(row.contextChars, [...row.evidence].length);
    if (arm === 'candidate') continue;
    const included = (arm === 'mem0-raw' ? raw : original).rows[i];
    const results = included.results ?? [];
    const text = control
      ? results.join('\n')
      : results.map((x) => [...x].slice(0, 160).join('')).join('\n');
    assert.equal(row.evidence, text ? '相关历史记录：\n' + text : '');
    assert.equal(row.writes, included.writes.length);
    assert.equal(row.writeFailed, included.writeFailed);
    if (control) {
      assert.equal(row.reused, primary.rows[i].evidence === row.evidence);
      if (row.reused) assert.equal(row.answer, primary.rows[i].answer);
    }
  }
  if (arm !== 'candidate')
    summary.push({
      arm,
      correct: r.correct,
      total: r.total,
      reused: r.rows.filter((row) => row.reused).length,
      candidateVsControl: paired(r.rows.map((mem0, i) => ({ mem0, candidate: candidate.rows[i] }))),
    });
}
const result = {
  controlProtocolSha256: sha(controls),
  candidateCorrect: candidate.correct,
  summary,
};
await writeFile(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(result));
