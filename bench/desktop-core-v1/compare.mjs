import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { suiteFile as local, verifyCandidate } from './suite.mjs';

const [mem0Path, baselinePath, candidatePath, output] = process.argv.slice(2);
assert.ok(
  output,
  'node compare.mjs <mem0.json> <baseline.json> <candidate.json> <new summary.json>',
);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const protocolBytes = await readFile(local('protocol.json'));
const protocol = JSON.parse(protocolBytes);
const data = await readFile(local('cases.json'));
const keyBytes = await readFile(local('gold.json'));
assert.equal(sha(data), protocol.casesSha256);
assert.equal(sha(keyBytes), protocol.goldSha256);
const key = JSON.parse(keyBytes);
const reports = await Promise.all(
  [mem0Path, baselinePath, candidatePath].map(async (path) => JSON.parse(await readFile(path))),
);
for (const [index, report] of reports.entries()) {
  assert.equal(report.arm, protocol.arms[index]);
  if (report.arm === 'candidate') await verifyCandidate(report.packageSha256);
  if (report.arm === 'baseline') assert.equal(report.packageSha256, protocol.baselineSha256);
  assert.equal(report.cli, protocol.cli);
  assert.equal(report.reader, protocol.model);
  assert.equal(report.casesSha256, protocol.casesSha256);
  assert.equal(report.total, protocol.cases);
  assert.equal(report.correct, report.rows.filter((r) => r.correct).length);
  assert.equal(
    report.invalid,
    report.rows.filter((r) =>
      protocol.shortAnswerInstruction ? !r.answer : !/^[ABCD]$/u.test(r.answer),
    ).length,
  );
  assert.equal(report.protocolSha256, sha(protocolBytes));
  assert.equal(report.budgetProtocolSha256, reports[0].budgetProtocolSha256);
  if (report.budgetProtocolSha256)
    assert.equal(report.budgetProtocolSha256, sha(await readFile(local('budget-protocol.json'))));
  assert.deepEqual(
    report.rows.map((r) => r.id),
    JSON.parse(data).map((s) => s.id),
  );
  for (const row of report.rows) {
    const target = key[row.id];
    assert.equal(row.answer, row.answer.trim());
    if (protocol.shortAnswerInstruction) {
      const accept = new RegExp('^(?:' + target.pattern + ')$', 'u');
      assert.ok(accept.test(target.answer) && !accept.test(''));
      assert.equal(row.correct, !row.writeFailed && !!row.answer && accept.test(row.answer));
    } else assert.equal(row.correct, !row.writeFailed && row.answer === target);
    assert.equal(row.contextChars, [...row.evidence].length);
  }
}
// The uncapped protocol binds scoring to what the SDK actually retrieved.
// Check every first-answer input before computing a comparison.
if (protocol.fullNativeResults === true) {
  const native = JSON.parse(await readFile(join(dirname(mem0Path), 'extraction.json')));
  assert.equal(native.version, '3.3.1');
  assert.equal(native.verbatim, undefined);
  assert.equal(native.casesSha256, sha(data));
  assert.equal(native.rows.length, protocol.cases);
  for (const [index, source] of native.rows.entries()) {
    const row = reports[0].rows[index];
    const full = (source.results ?? []).join('\n');
    assert.equal(row.id, source.id);
    assert.equal(row.writeFailed, source.writeFailed);
    assert.equal(row.writes, source.writes.length);
    if (!source.writeFailed) assert.equal(row.writes, protocol.writesEach);
    assert.equal(source.context, full);
    assert.equal(row.evidence, full ? '相关历史记录：\n' + full : '');
  }
}
function paired(a, b) {
  const counts = { bothCorrect: 0, bothWrong: 0, candidateOnly: 0, referenceOnly: 0 };
  for (const [i, row] of a.rows.entries()) {
    const reference = b.rows[i].correct;
    if (row.correct && reference) counts.bothCorrect++;
    else if (row.correct) counts.candidateOnly++;
    else if (reference) counts.referenceOnly++;
    else counts.bothWrong++;
  }
  const n = counts.candidateOnly + counts.referenceOnly;
  const k = Math.min(counts.candidateOnly, counts.referenceOnly);
  let sum = 1;
  let coefficient = 1;
  for (let i = 1; i <= k; i++) {
    coefficient *= (n - i + 1) / i;
    sum += coefficient;
  }
  return { ...counts, exactTwoSidedP: Math.min(1, (2 * sum) / 2 ** n) };
}
const counts = reports.map((r) => ({
  arm: r.arm,
  correct: r.correct,
  total: r.total,
  invalid: r.invalid,
  nativeWriteFailed: r.rows.filter((row) => row.writeFailed).length,
  evidenceChars: r.rows.map((row) => row.contextChars),
}));
const summary = {
  suite: protocol.suite,
  protocolSha256: sha(protocolBytes),
  budgetProtocolSha256: reports[0].budgetProtocolSha256,
  counts,
  candidateVsMem0: paired(reports[2], reports[0]),
  candidateVsBaseline: paired(reports[2], reports[1]),
};
await writeFile(output, JSON.stringify(summary, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(summary));
