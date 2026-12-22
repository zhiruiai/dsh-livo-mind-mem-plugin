import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const load = (path) => JSON.parse(readFileSync(new URL(path + '.json', import.meta.url)));
const lock = load('lock');
const previous = [
  ...Array.from({ length: 18 }, (_, i) => load('../desktop-core-v' + (i + 1) + '/cases')),
  ...[
    'v11/holdout',
    'v11/unseen',
    'v11/replay',
    'v12/rc4/new',
    'v12/rc4/changes',
    'v12/rc4/replay',
    'v12/rc5/new',
    'v12/rc5/changes',
    'v13/dsh/new',
    'v13/dsh/changes',
  ].map((name) => load('../' + name).cases),
].flat();
// Whole utterances only. Textual non-overlap cannot establish unseen semantics.
const normal = (s) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\s]/gu, '');
const oldQueries = new Set(previous.map((r) => normal(r.query)));
const oldQuotes = new Set(previous.flatMap((r) => r.text).map(normal));
console.log('Previous unique queries and source statements', oldQueries.size, oldQuotes.size);

export function auditShared(questions, history) {
  const queries = questions.map(normal);
  const quotes = history.map(normal);
  assert.equal(queries.length, new Set(queries).size);
  assert.equal(quotes.length, new Set(quotes).size);
  const old = new Set([...oldQueries, ...oldQuotes]);
  const shared = [...queries, ...quotes].filter((value) => old.has(value));
  console.log('Whole-line matches with old suites', shared.length);
  assert.deepEqual(shared, []);
  for (const q of queries) oldQueries.add(q);
  for (const s of quotes) oldQuotes.add(s);
}

export function auditNovelty(cases, count = lock.questions, writes = 2) {
  assert.equal(cases.length, count);
  assert(cases.every((r) => r.text.length === writes));
  auditShared(
    cases.map((r) => r.query),
    cases.flatMap((r) => r.text),
  );
  // A second transparent signal for similar wording, not a resampling rule.
  function grams(row) {
    const tokens = new Set();
    for (const s of [row.query, ...row.text].map(normal)) {
      for (let i = 2; i < s.length; i++) tokens.add(s.slice(i - 2, i + 1));
    }
    return tokens;
  }
  const prior = previous.map(grams);
  const overlap = cases.map(grams).map((a) =>
    Math.max(
      ...prior.map((b) => {
        const shared = [...a].filter((t) => b.has(t)).length;
        return shared / (a.size + b.size - shared);
      }),
    ),
  );
  console.log('Max character trigram Jaccard with earlier tasks', Math.max(...overlap).toFixed(3));
  previous.push(...cases);
}

const summary = load('perltqa/summary'),
  before = load('../v13/perltqa/summary');
assert.equal(summary.arms.candidate.artifact, lock.sha256.artifact);
assert.deepEqual(summary.arms.mem0, before.arms.mem0);
for (const name of [
  'inputs_sha256',
  'gold_sha256',
  'base_protocol_sha256',
  'driver_sha256',
  'score_sha256',
])
  assert.equal(summary[name], before[name]);
for (const k of ['hit_at_1', 'hit_at_2']) {
  for (const field of ['candidate', 'mem0', 'candidate_only', 'mem0_only']) {
    const total = Object.values(summary.sections).reduce((v, s) => v + s[k][field], 0);
    assert.equal(total, summary.overall[k][field]);
  }
  for (const [name, section] of Object.entries(summary.sections)) {
    const pair = section[k];
    assert.equal(section.questions, before.sections[name].questions);
    assert.equal(pair.mem0, before.sections[name][k].mem0);
    assert.equal(pair.candidate - pair.candidate_only, pair.mem0 - pair.mem0_only);
    assert.equal(
      Number((((pair.candidate - pair.mem0) * 100) / section.questions).toFixed(3)),
      pair.delta_pp,
    );
  }
}

import './dsh/verify.mjs';
import './host/verify.mjs';

const first = load('dsh/primary');
const secondLock = load('confirmation/lock');
function auditRound(data, pinned) {
  const { protocol: p, cases } = data;
  assert.equal(data.version, pinned.version);
  assert.equal(data.archiveSha256, pinned.sha256.artifact);
  assert.equal(p.casesSha256, pinned.sha256.inputs);
  assert.equal(p.goldSha256, pinned.sha256.gold);
  assert.equal(data.protocolSha256, pinned.sha256.protocol);
  assert.equal(data.baselineSha256, pinned.sha256.baselines);
  assert.equal(p.fingerprints['public/diagnostic.mjs'], pinned.sha256.diagnostic);
  assert.equal(cases.filter((row) => row.category !== 'abstention').length, pinned.answerable);
  auditNovelty(cases);
  // Quote presence is a diagnostic. It excludes paraphrases and does not
  // certify that the model used both pieces of evidence correctly.
  for (const category of ['people', 'time', 'quantity']) {
    const rows = cases.filter((r) => r.category === category);
    const both = rows.filter((r) => r.text.every((t) => r.candidate.evidence.includes(t)));
    console.log(
      pinned.version,
      category,
      'both source texts',
      both.length,
      'of',
      rows.length,
      'strict hits among these',
      both.filter((r) => r.candidate.ok).length,
    );
  }
}
auditRound(first, lock);
assert.equal(secondLock.primary, lock.primary);

const host = load('host/short-answer');
assert.equal(host.sha256, secondLock.sha256.artifact);
assert.equal(host.uniqueSessions, 6);
assert.equal(host.turns.length, 6);
assert(host.turns.every((t) => t.streamMatches && t.persistedMatches));
const [short, regular, missing, mismatch] = host.turns.slice(2);
assert.equal(short.rawText, first.cases.find((c) => c.id === 'fresh-04').candidate.answer);
assert.equal(regular.rawText, short.rawText);
assert.equal(short.finalText, '51本');
assert(short.brief && !regular.brief && missing.brief && mismatch.brief);
for (const turn of [regular, missing, mismatch]) assert.equal(turn.rawText, turn.finalText);
for (const turn of host.turns.slice(2)) assert.equal(turn.references, 2);

import './confirmation/verify.mjs';
const second = load('confirmation/primary');
auditRound(second, secondLock);
for (const key of [
  'cli',
  'reader',
  'readerConfig',
  'mem0',
  'plugin',
  'embeddingSha256',
  'compact',
  'shortAnswerInstruction',
])
  assert.deepEqual(second.protocol[key], first.protocol[key], key);
for (const file of [
  'public/diagnostic.mjs',
  'suite.mjs',
  'extract.mjs',
  'local-only.cjs',
  'env.mjs',
  'embeddings.mjs',
  'run.mjs',
  'driver.mjs',
  'launch.mjs',
]) {
  const hash = first.protocol.fingerprints[file];
  assert.match(hash, /^[a-f0-9]{64}$/u);
  assert.equal(second.protocol.fingerprints[file], hash, file);
}
console.log('Both DSH protocols, candidate packages, host checks and retrieval counts verified.');
