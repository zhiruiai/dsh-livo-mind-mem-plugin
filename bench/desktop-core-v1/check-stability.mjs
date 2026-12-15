import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const read = async (path, expected) => {
  const data = await readFile(new URL('../' + path + '.json', import.meta.url));
  if (expected) assert.equal(createHash('sha256').update(data).digest('hex'), expected);
  return JSON.parse(data);
};
const name = 'desktop-core-v8/';
const protocolBytes = await readFile(new URL('../' + name + 'protocol.json', import.meta.url));
const protocol = JSON.parse(protocolBytes);
const cases = await read(name + 'cases', protocol.casesSha256);
const gold = await read(name + 'gold', protocol.goldSha256);
const hashes = new Map();
for (const [suite, rc] of [
  [8, 25],
  [9, 26],
  [10, 27],
]) {
  const lock = await read('desktop-core-v' + suite + '/candidate-lock');
  await read('desktop-core-v' + suite + '/protocol', lock.protocolSha256);
  hashes.set(rc, lock.candidateSha256);
}
// This follow-up is a code fix, not a new blind trial.
hashes.set(28, '014a479b8f8867cd7926ec7cd20490a073f836827b4c6f6e0d46a38078cac13f');

for (const [rc, archive] of hashes) {
  const run = await read('desktop-core-validation/rc' + rc + '-stability');
  assert.equal(run.arm, 'stability');
  assert.equal(run.protocolSha256, createHash('sha256').update(protocolBytes).digest('hex'));
  assert.equal(run.packageSha256, archive);
  assert.equal(run.casesSha256, protocol.casesSha256);
  assert.equal(run.reader, protocol.model);
  assert.equal(run.cli, protocol.cli);
  assert.equal(run.total, protocol.cases);
  assert.deepEqual(
    run.rows.map((r) => r.id),
    cases.map((c) => c.id),
  );
  const counts = {
    first: 0,
    allCorrect: 0,
    correctReplies: 0,
    identical: 0,
    identicalEvidence: 0,
    changedDespiteSameEvidence: 0,
  };
  for (const row of run.rows) {
    assert.equal(row.writes, protocol.writesEach);
    assert.equal(row.writeFailed, false);
    assert.equal(row.repeats.length, 2);
    const turns = [row, ...row.repeats];
    const pattern = new RegExp('^(?:' + gold[row.id].pattern + ')$', 'u');
    const matches = turns.map(({ answer, evidence }) => {
      assert.equal(answer, answer.trim());
      assert.equal(typeof evidence, 'string');
      return answer.length > 0 && pattern.test(answer);
    });
    assert.equal(row.correct, matches[0]);
    const same = turns.every((t) => t.answer === row.answer);
    const evidence = turns.every((t) => t.evidence === row.evidence);
    counts.first += Number(matches[0]);
    counts.allCorrect += Number(matches.every(Boolean));
    counts.correctReplies += matches.filter(Boolean).length;
    counts.identical += Number(same);
    counts.identicalEvidence += Number(evidence);
    counts.changedDespiteSameEvidence += Number(evidence && !same);
    console.log(rc, row.id, matches.map(Number).join(''), same, evidence);
  }
  assert.equal(run.correct, counts.first);
  console.log({ rc, cases: cases.length, ...counts });
}
