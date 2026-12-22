// Verify all end-to-end scores and guard against silently changing a
// reference arm between discovery and replay.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import './rc4/verify.mjs';
import './rc5/verify.mjs';
import './state-check.mjs';

const load = (name) => JSON.parse(readFileSync(new URL('./' + name + '.json', import.meta.url)));
for (const group of ['new', 'replay', 'changes']) {
  const before = load('rc4/' + group);
  const after = load('rc5/old-' + group);
  assert.equal(before.archiveSha256.candidate, after.archiveSha256.rc4);
  assert.deepEqual(before.protocol, after.protocol);
  for (const [i, row] of before.cases.entries()) {
    const rerun = after.cases[i];
    for (const field of ['id', 'text', 'query', 'gold', 'infer', 'raw'])
      assert.deepEqual(row[field], rerun[field]);
    assert.deepEqual(row.candidate, rerun.rc4);
  }
}
const all = ['new', 'changes', 'old-new', 'old-changes', 'old-replay'].flatMap(
  (group) => load('rc5/' + group).cases,
);
assert.equal(new Set(all.map((row) => row.query)).size, all.length);
const demo = load('rc5/demo');
assert.equal(demo.archiveSha256, load('rc5/new').archiveSha256.candidate);
assert.equal(load('perltqa/summary').arms.candidate.artifact, demo.archiveSha256);
assert.equal(
  load('perltqa/summary').arms.mem0.rows_sha256,
  load('../perltqa-rc35/mixed.results').arms.mem0.rows_sha256,
);
assert.equal(demo.sessions, 12);
assert.deepEqual(
  demo.rows.map((row) => row.answer),
  ['北馆', '南馆', '西馆'],
);
for (const row of demo.rows) {
  assert.ok(
    row.query && row.model === false && demo.text.every((line) => row.evidence.includes(line)),
  );
  console.log(row.query, row.answer);
}

// This is a second host configuration, with cached retrieval for Mem0.
const base = load('rc5/changes');
const file = readFileSync(new URL('./rc5/sensitivity.json', import.meta.url), 'utf8').replaceAll(
  '\r\n',
  '\n',
);
assert.equal(
  createHash('sha256').update(file).digest('hex'),
  '24d4a1d1f489fab2384482afa493eb4ba907df3f6a814e26828928c70b3ba98a',
);
const run = JSON.parse(file);
assert.equal(run.sessions, 48);
assert.equal(run.sourceProtocolSha256, base.protocolSha256);
assert.equal(run.archiveSha256.candidate, demo.archiveSha256);
assert.equal(run.shortAnswerInstruction, base.protocol.shortAnswerInstruction);
assert.equal(run.cases.length, base.cases.length);
for (const [i, row] of run.cases.entries()) {
  const reference = base.cases[i];
  for (const field of ['id', 'category', 'query', 'text', 'gold'])
    assert.deepEqual(row[field], reference[field]);
  for (const key of ['raw', 'infer']) assert.equal(row[key].evidence, reference[key].evidence);
  assert.notEqual(row.candidate.evidence, reference.candidate.evidence);
}
for (const key of ['raw', 'infer', 'candidate']) {
  const stats = run.audit[key];
  assert.equal(stats.httpErrors + stats.reasoning, 0);
  assert.equal(stats.requests, stats.finishReasons.stop);
  const hits = run.cases.filter((row) => {
    const ok = new RegExp('^(?:' + row.gold.pattern + ')$', 'u').test(row[key].answer.trim());
    assert.equal(row[key].ok, ok);
    return ok;
  });
  assert.equal(hits.length, run.correct[key]);
  const extra = run.cases.filter(
    (row) => !row[key].ok && row[key].answer.includes(row.gold.answer),
  );
  console.log(run.reader.model, key, {
    correct: hits.length,
    containsAnswerButMissed: extra.length,
  });
}
