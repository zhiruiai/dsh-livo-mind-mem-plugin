// Verify the published first answers locally with Node.js 24. No model calls.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { score } from './diagnostic.mjs';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const sha = (s) => createHash('sha256').update(s).digest('hex');
const hash = (x) => sha(JSON.stringify(x, null, 2) + '\n');
const data = JSON.parse(read('primary.json'));
const { cases, protocol, stats } = data;
assert.equal(hash(data), '57bcb1a1645eeea5019108df32cdb7bce4ce4595c2b2f9feac4b1fcbdfc6e513');
assert.equal(data.archiveSha256, '25b16bce5d66d322acbfebf988a994bc11e921afa3351ccb3afb0b23606c8136');
assert.equal(hash(protocol), '078c4b43f901343d2f3b842db552c48fa033fe67f554ed628e600526cb0e225e');
assert.equal(data.protocolSha256, hash(protocol));
assert.equal(sha(read('diagnostic.mjs').replaceAll('\r\n', '\n')), protocol.fingerprints['public/diagnostic.mjs']);
assert.equal(hash(cases.map(({ id, category, text, query }) => ({ id, category, text, query }))), protocol.casesSha256);
assert.equal(hash(Object.fromEntries(cases.map((r) => [r.id, r.gold]))), protocol.goldSha256);
assert.equal(hash(cases.map(({ candidate, ...row }) => row)), 'ae0780d20bbf09acce1c68d8d9814d0a87ede97289861ff7d460157df36e9da3');
assert.equal(data.baselineSha256, 'ae0780d20bbf09acce1c68d8d9814d0a87ede97289861ff7d460157df36e9da3');
assert.equal(data.sessions, 120);
assert.equal(cases.length, 24);
assert.equal(new Set(cases.map((r) => r.id)).size, 24);
const categories = ['people', 'time', 'quantity', 'abstention'];
for (const category of categories) assert.equal(cases.filter((r) => r.category === category).length, 6);
const groups = ['raw', 'infer', 'candidate'];
const exact = {};
const hits = {};
const known = {};

for (const key of groups) {
  const m = stats[key];
  assert.equal(m.reader.calls, Object.values(m.finish).reduce((a, b) => a + b));
  assert.equal(m.reader.calls, Object.values(m.caps).reduce((a, b) => a + b));
  for (const limits of Object.keys(m.caps)) {
    const [requested, actual] = limits.split('->');
    assert.equal(+actual, Math.min(512, requested === 'default' ? 512 : +requested));
  }
  for (const field of ['non200', 'hostFailures', 'reasoning']) assert.equal(m[field], 0);
  assert.equal(m.modelReplies, cases.filter((r) => r[key].model).length);
  const checks = cases.map((r) => {
    assert.equal(r.text.length, 2);
    assert(score(r, r.gold.answer).exact && !score(r, '').exact);
    const row = r[key];
    assert(row.answer.trim() && typeof row.evidence === 'string' && typeof row.model === 'boolean');
    if (key === 'candidate') {
      assert(row.writeReplies.length === 2 && row.writeReplies.every((s) => s.trim()));
    } else {
      assert.equal(row.writes.length, 2);
      assert([0, 1, 2].includes(row.retrieved));
      assert(row.retrieved ? row.evidence.startsWith('相关历史记录：\n') : !row.evidence);
      if (key === 'raw') assert(row.finishes.length === 0 && row.writes.every((n) => n > 0));
      if (key === 'infer') assert(row.finishes.length >= 2 && row.finishes.every((s) => s === 'stop'));
    }
    const result = score(r, row.answer);
    assert.equal(result.exact, row.ok, r.id + ' ' + key);
    return result;
  });
  if (key !== 'candidate') {
    const a = m.mem0;
    const writes = cases.flatMap((r) => r[key].writes);
    assert.equal(a.writes, writes.length);
    assert.equal(a.returned, writes.reduce((x, y) => x + y));
    assert.equal(a.emptyWrites, writes.filter((n) => !n).length);
    assert.equal(a.searches, cases.length);
    assert.equal(a.retrieved, cases.reduce((x, r) => x + r[key].retrieved, 0));
    assert.equal(a.emptySearches, cases.filter((r) => !r[key].retrieved).length);
    assert.equal(a.extractor.calls, cases.flatMap((r) => r[key].finishes).length);
    for (const field of ['sdkFailures', 'non200', 'truncations']) assert.equal(a[field], 0);
  }
  exact[key] = checks.map((r) => r.exact);
  const breakdown = Object.fromEntries(categories.map((cat) => [
    cat, cases.filter((r, i) => r.category === cat && exact[key][i]).length,
  ]));
  hits[key] = exact[key].filter(Boolean).length;
  known[key] = hits[key] - breakdown.abstention;
  const diagnostic = checks.filter((r) => r.unique).length;
  assert.equal(hits[key], data.correct[key]);
  assert.equal(known[key], data.answerable[key]);
  assert.equal(diagnostic, data.unique[key]);
  console.log(key, { strict: hits[key], answerable: known[key], diagnostic, ...breakdown });
}

function compare(reference, answerableOnly) {
  let wins = 0, losses = 0;
  for (const [i, row] of cases.entries()) {
    if (answerableOnly && row.category === 'abstention') continue;
    if (exact.candidate[i] && !exact[reference][i]) wins++;
    if (exact[reference][i] && !exact.candidate[i]) losses++;
  }
  let sum = 1, term = 1;
  const n = wins + losses;
  for (let k = 1; k <= Math.min(wins, losses); k++) {
    term *= (n + 1 - k) / k;
    sum += term;
  }
  return { wins, losses, p: Math.min(1, 2 * sum / 2 ** n) };
}
for (const reference of ['raw', 'infer']) {
  console.log('candidate vs', reference, {
    overall: compare(reference, false),
    answerable: compare(reference, true),
  });
}
const passed = ['raw', 'infer'].every((k) => hits.candidate > hits[k] && known.candidate > known[k]);
assert.equal(data.passed, passed);
console.log('Strictly higher than both Mem0 baselines on both metrics', passed);
