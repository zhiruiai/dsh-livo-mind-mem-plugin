// Supplement to v11 only. Never replace or reinterpret the primary regex flags.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [dir, mode, output] = process.argv.slice(2);
assert.ok(dir && ['mask', 'score'].includes(mode) && output);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const read = (name) => readFile(new URL('../desktop-core-v11/' + name, import.meta.url));
const protocol = JSON.parse(await read('protocol.json'));
const lock = JSON.parse(await read('candidate-lock.json'));
assert.equal(lock.protocolSha256, sha(await read('protocol.json')));
const key = JSON.parse(await read('gold.json'));
const cases = JSON.parse(await read('cases.json'));
assert.equal(sha(await read('cases.json')), protocol.casesSha256);
assert.equal(sha(await read('gold.json')), protocol.goldSha256);
const re = (id) => new RegExp('^(?:' + key[id].pattern + ')$', 'u');
const invalidLabels = cases.filter(({ id }) => !re(id).test(key[id].answer)).map((c) => c.id);
assert.equal(invalidLabels.length, 13);
const masked = new Map();
const inputs = ['mem0-native', 'baseline', 'candidate'];
const reports = await Promise.all(
  inputs.map(async (name) => JSON.parse(await readFile(join(dir, name + '.json')))),
);
const extraction = JSON.parse(await readFile(join(dir, 'extraction.json')));
assert.equal(extraction.version, '3.3.1');
assert.equal(extraction.verbatim, undefined);
assert.equal(extraction.casesSha256, protocol.casesSha256);
const code = ({ id, answer }) => sha(JSON.stringify([id, answer])).slice(0, 12);
for (const [i, r] of reports.entries()) {
  assert.equal(r.arm, protocol.arms[i]);
  assert.equal(r.protocolSha256, lock.protocolSha256);
  assert.equal(r.casesSha256, protocol.casesSha256);
  assert.equal(r.reader, protocol.model);
  assert.equal(r.cli, protocol.cli);
  assert.equal(r.packageSha256, [undefined, protocol.baselineSha256, lock.candidateSha256][i]);
  assert.equal(r.rows.length, protocol.cases);
  for (const [j, row] of r.rows.entries()) {
    const { id, answer, writeFailed } = row;
    assert.equal(id, cases[j].id);
    assert.equal(answer, answer.trim());
    assert.equal(row.contextChars, [...row.evidence].length);
    if (!writeFailed) assert.equal(row.writes, protocol.writesEach);
    assert.equal(row.correct, !writeFailed && !!answer && re(id).test(answer));
    if (i === 0) {
      const x = extraction.rows[j];
      assert.equal(id, x.id);
      assert.equal(writeFailed, x.writeFailed);
      const full = (x.results ?? []).join('\n');
      assert.equal(row.evidence, full ? '相关历史记录：\n' + full : '');
    }
    const token = code(row);
    const item = { token, id, answer };
    if (masked.has(token)) assert.deepEqual(masked.get(token), item);
    masked.set(token, item);
  }
  assert.equal(r.correct, r.rows.filter((row) => row.correct).length);
}
const ordered = [...masked.values()].sort((a, b) => (a.token < b.token ? -1 : 1));
async function emit(x) {
  await writeFile(output, JSON.stringify(x, null, 2) + '\n', { flag: 'wx' });
}
if (mode === 'mask') await emit(ordered);
else {
  const judgments = JSON.parse(await read('judgments.json'));
  assert.deepEqual(
    Object.keys(judgments).sort(),
    ordered.map((r) => r.token),
  );
  for (const j of Object.values(judgments)) assert.ok(j === 0 || j === 1);
  const summary = {
    invalidLabels,
    rubricSha256: sha(await read('rubric.md')),
    uniqueResponses: ordered.length,
    arms: {},
  };
  for (const r of reports) {
    const semantic = { updates: 0, reasoning: 0, stable: 0 };
    const reviewed = r.rows.map((row, i) => {
      const token = code(row);
      const correct = !row.writeFailed && !!row.answer && judgments[token] === 1;
      semantic[cases[i].category] += Number(correct);
      return { id: row.id, token, correct };
    });
    summary.arms[r.arm] = {
      originalRegex: r.correct,
      semantic,
      total: reviewed.filter((r) => r.correct).length,
      reviewed,
    };
  }
  await emit(summary);
  for (const [name, { originalRegex, semantic, total }] of Object.entries(summary.arms))
    console.log(name, originalRegex, semantic, total);
}
