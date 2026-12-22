// Loading v14 checks the earlier results before comparing these new inputs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { auditNovelty } from '../v14/verify.mjs';
export { auditNovelty };

const load = (name) => JSON.parse(readFileSync(new URL(name + '.json', import.meta.url)));
const lock = load('lock');
const host = load('short-answer');
assert.equal(host.sha256, lock.sha256.artifact);
assert.equal(host.plugin, lock.version);
assert.equal(host.uniqueSessions, 9);
assert.equal(host.passed, 9);
assert.equal(host.blockedConnections, 0);
assert.equal(host.turns.length, 9);
assert(host.turns.every((t) => t.streamMatches && t.persistedMatches));
const [short, regular, ...counterexamples] = host.turns.slice(2);
assert.equal(
  short.rawText,
  load('../v14/dsh/primary').cases.find((c) => c.id === 'fresh-04').candidate.answer,
);
assert.equal(regular.rawText, short.rawText);
assert.equal(short.finalText, '51本');
assert(short.brief && !regular.brief && counterexamples.every((t) => t.brief));
for (const t of [regular, ...counterexamples]) assert.equal(t.finalText, t.rawText);
for (const t of host.turns.slice(2)) assert.equal(t.references, 2);
assert.deepEqual(
  counterexamples.slice(-3).map((t) => t.rawText),
  ['1,200 + 30 = 230本。', '至少 12 + 3 = 15本。', '不知道。\n12 + 3 = 15本。'],
);
console.log('Verified 9 independent DSH sessions with a simulated reader.');

const link = load('complement');
assert.equal(link.sha256, lock.sha256.artifact);
assert.equal(link.uniqueSessions, 6);
assert.equal(link.blockedConnections, 0);
assert.equal(link.controls.length, 3);
const [valid, skip, unrelated] = link.controls;
const [duration, distractor, finish] = link.records;
for (const c of link.controls) {
  assert.equal(c.first, c.recordIds[2]);
  assert.deepEqual(c.offered, [c.recordIds[0]]);
  assert.equal(c.tokenLimit, 8);
  assert(c.sameSelectorPayload && c.readerMatchesLog);
  assert(c.memory.includes(finish));
  assert(!c.memory.includes(distractor));
}
assert.equal(valid.second, valid.recordIds[0]);
assert.equal(skip.second, 0);
assert.equal(unrelated.second, unrelated.recordIds[1]);
assert(valid.memory.includes(duration));
assert(valid.memory.includes('09:25 − 45分钟 = 08:40'));
assert.equal(skip.memory, unrelated.memory);
assert(!skip.memory.includes(duration) && !skip.memory.includes('08:40'));
console.log('Verified conditional selection and rejection of an out-of-scope duration.');

import './dsh/verify.mjs';
const data = load('dsh/interference');
const { protocol: p, cases } = data;
assert.equal(data.version, lock.version);
assert.equal(data.archiveSha256, lock.sha256.artifact);
assert.equal(data.protocolSha256, lock.sha256.protocol);
assert.equal(p.casesSha256, lock.sha256.inputs);
assert.equal(p.goldSha256, lock.sha256.gold);
assert.equal(p.fingerprints['public/score.mjs'], lock.sha256.scorer);
assert.equal(data.baselineSha256, lock.sha256.baselines);
assert.equal(data.recovery.baselineFilesSha256, lock.sha256.rawBaselines);
auditNovelty(cases, lock.questions, lock.recordsEach);
const both = cases.filter((r) =>
  r.gold.relevantPositions.every((i) => r.candidate.evidence.includes(r.text[i - 1])),
);
const incomplete = cases.filter((r) => r.candidate.ok === null);
const failed = cases.filter((r) => r.candidate.ok === false);
assert.deepEqual(
  both.map((r) => r.id),
  ['mix-02', 'mix-03', 'mix-07', 'mix-08'],
);
assert(both.every((r) => r.candidate.ok));
assert.deepEqual(
  failed.map((r) => r.id),
  ['mix-04', 'mix-05'],
);
assert.deepEqual(
  incomplete.map((r) => r.id),
  ['mix-01', 'mix-06'],
);
const positions = (r) =>
  r.text.flatMap((s, i) => (r.candidate.evidence.includes(s) ? [i + 1] : []));
assert(failed.every((r) => positions(r).length === 1));
assert(incomplete.every((r) => positions(r).some((i) => !r.gold.relevantPositions.includes(i))));
console.log('Both relevant sources visible:', both.length, 'of', cases.length);
