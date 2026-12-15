import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [mode, dir, output] = process.argv.slice(2);
assert.ok(
  ['blind', 'score'].includes(mode) && dir && output,
  'node grade-free.mjs <blind|score> <reports directory> <new output.json>',
);
const hash = (data) => createHash('sha256').update(data).digest('hex');
const local = (file) => readFile(new URL(file + '.json', import.meta.url));
const load = async (name) => JSON.parse(await readFile(join(dir, name + '.json')));
const protocolBytes = await local('protocol');
const protocol = JSON.parse(protocolBytes);
const freeBytes = await local('free-protocol');
const free = JSON.parse(freeBytes);
const lock = JSON.parse(await local('candidate-lock'));
const questions = await local('cases');
const rubric = await local('free-rubric');
assert.equal(hash(protocolBytes), free.protocolSha256);
assert.equal(hash(protocolBytes), lock.protocolSha256);
assert.equal(hash(questions), protocol.casesSha256);
assert.equal(hash(rubric), free.rubricSha256);
const cases = JSON.parse(questions);
const criteria = JSON.parse(rubric);
const ids = cases.map((c) => c.id);
assert.equal(new Set(ids).size, protocol.cases);
assert.deepEqual(Object.keys(criteria).sort(), [...ids].sort());
const extraction = await load('extraction');
assert.equal(extraction.casesSha256, hash(questions));
assert.equal(extraction.version, '3.3.1');
assert.deepEqual(
  extraction.rows.map((row) => row.id),
  ids,
);
const arms = ['candidate', 'mem0'];
const reports = await Promise.all(arms.map((arm) => load('free-' + arm)));
for (const [i, report] of reports.entries()) {
  assert.equal(report.arm, 'free-' + arms[i]);
  assert.equal(report.cli, protocol.cli);
  assert.equal(report.reader, protocol.model);
  assert.equal(report.protocolSha256, hash(protocolBytes));
  assert.equal(report.freeProtocolSha256, hash(freeBytes));
  assert.equal(report.casesSha256, hash(questions));
  assert.deepEqual(
    report.rows.map((r) => r.id),
    ids,
  );
  for (const [j, row] of report.rows.entries()) {
    assert.equal(row.contextChars, [...row.evidence].length);
    assert.equal(typeof row.answer, 'string');
    assert.equal(row.answer.trim(), row.answer);
    if (i === 0) {
      assert.equal(report.packageSha256, lock.candidateSha256);
      assert.equal(row.writes, protocol.writesEach);
      assert.equal(row.writeFailed, false);
    } else {
      const native = extraction.rows[j];
      assert.equal(row.writeFailed, native.writeFailed);
      assert.equal(row.writes, native.writes.length);
      assert.equal(row.evidence, native.context ? '相关历史记录：\n' + native.context : '');
    }
  }
}

const blinded = cases.map(({ id, query }, i) => ({
  id,
  query,
  criterion: criteria[id],
  responses: [...new Set(reports.map((r) => r.rows[i].answer))].sort((a, b) =>
    hash(id + a).localeCompare(hash(id + b)),
  ),
}));
const encode = (value) => JSON.stringify(value, null, 2) + '\n';

function paired(rows) {
  const candidateOnly = rows.filter((r) => r.candidate.correct && !r.mem0.correct).length;
  const referenceOnly = rows.filter((r) => !r.candidate.correct && r.mem0.correct).length;
  const bothCorrect = rows.filter((r) => r.candidate.correct && r.mem0.correct).length;
  const bothWrong = rows.length - candidateOnly - referenceOnly - bothCorrect;
  const n = candidateOnly + referenceOnly;
  let sum = 1,
    term = 1;
  for (let k = 1; k <= Math.min(candidateOnly, referenceOnly); k++) {
    term *= (n - k + 1) / k;
    sum += term;
  }
  return {
    candidateOnly,
    referenceOnly,
    bothCorrect,
    bothWrong,
    exactTwoSidedP: Math.min(1, (2 * sum) / 2 ** n),
  };
}

async function grade() {
  const blindSha256 = hash(encode(blinded));
  const judges = await Promise.all([1, 2, 3].map((n) => load('free-votes-' + n)));
  for (const judge of judges) {
    assert.equal(judge.blindSha256, blindSha256);
    assert.deepEqual(Object.keys(judge.votes).sort(), [...ids].sort());
    for (const { id, responses } of blinded) {
      const votes = judge.votes[id];
      assert.ok(Array.isArray(votes) && votes.length === responses.length);
      assert.ok(votes.every((x) => x === 0 || x === 1));
    }
  }
  const rows = blinded.map(({ id, responses }, i) => {
    const row = { id };
    for (const [index, arm] of arms.entries()) {
      const { answer, writeFailed } = reports[index].rows[i];
      const votes = judges.map((j) => j.votes[id][responses.indexOf(answer)]);
      row[arm] = {
        answer,
        votes,
        correct: !writeFailed && !!answer && votes.reduce((a, b) => a + b, 0) >= 2,
      };
    }
    return row;
  });
  const counts = arms.map((arm) => ({
    arm,
    correct: rows.filter((row) => row[arm].correct).length,
    total: rows.length,
    nonUnanimous: rows.filter((row) => new Set(row[arm].votes).size > 1).length,
  }));
  return {
    freeProtocolSha256: hash(freeBytes),
    blindSha256,
    counts,
    candidateVsMem0: paired(rows),
    rows,
  };
}

const result = mode === 'blind' ? blinded : await grade();
await writeFile(output, encode(result), { flag: 'wx' });
console.log(
  mode === 'blind'
    ? hash(encode(blinded))
    : JSON.stringify([result.counts, result.candidateVsMem0]),
);
