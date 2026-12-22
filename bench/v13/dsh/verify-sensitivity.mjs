// Place with changes.json, diagnostic.mjs and sensitivity.json.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { score } from './diagnostic.mjs';

const file = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const digest = (text) => createHash('sha256').update(text).digest('hex');
const hash = (value) => digest(JSON.stringify(value, null, 2) + '\n');
const main = JSON.parse(file('changes.json'));
const data = JSON.parse(file('sensitivity.json'));
const { cases, audit, reader, correct, unique } = data;
assert.equal(digest(file('diagnostic.mjs').replaceAll('\r\n', '\n')), '5f120fa564f5bbd34ed9dce5df1add19ce2c1cb13e324cc5277738d1453eae76');
assert.equal(hash(data), 'd36bd0d6f4212a15c20f1dddf82544b7513b558de54c247e1954cd9b08e5068e');
assert.equal(hash(main.protocol), 'f725c9f1463691973ff0dbb1e4cee519e6d1005ebf282e3af91a44cbb87f2c02');
assert.equal(data.sourceProtocolSha256, hash(main.protocol));
assert.equal(data.shortAnswerInstruction, main.protocol.shortAnswerInstruction);
assert.equal(data.archiveSha256.candidate, main.archiveSha256.candidate);
assert.equal(data.sessions, 48);
assert.equal(cases.length, 8);
assert.equal(hash(reader), data.readerLockSha256);
assert.equal(reader.fingerprints['../candidate.tgz'], data.archiveSha256.candidate);
assert.equal(reader.seed, 42);
assert.equal(reader.reasoning, 'off');
assert.equal(reader.maxTokens, 64);
assert.equal(reader.temperature, 0);
assert.equal(reader.lowerRequestedCapsKept, true);
assert.equal(hash(cases.map(({ id, category, text, query }) => ({ id, category, text, query }))), main.protocol.casesSha256);
assert.equal(hash(Object.fromEntries(cases.map((c) => [c.id, c.gold]))), main.protocol.goldSha256);
for (const key of ['raw', 'infer', 'candidate']) {
  const m = audit[key];
  assert.equal(m.httpErrors, 0);
  assert.equal(m.reasoning, 0);
  assert.equal(Object.values(m.finishReasons).reduce((a,b) => a + b), m.requests);
  assert.equal(Object.values(m.limits).reduce((a,b) => a + b), m.requests);
  assert.equal(Object.values(m.requestedCaps).reduce((a,b) => a + b), m.requests);
  for (const limits of Object.keys(m.requestedCaps)) {
    const [requested, actual] = limits.split('->');
    assert.equal(+actual, Math.min(64, requested === 'default' ? 64 : +requested));
  }
  assert.equal(m.readExtract, m.extractCalls.length);
  assert(m.extractCalls.every((r) => r.requested === 32 && r.cap === 32));
  assert(Object.keys(m.limits).every((n) => +n > 0 && +n <= 64));
  assert.equal(m.modelReplies, cases.filter((r) => r[key].model).length);
  const checks = cases.map((r, i) => {
    const v = r[key];
    assert(v.answer.trim() && typeof v.model === 'boolean');
    if (key === 'candidate') assert(v.writeReplies.length === 3 && v.writeReplies.every((s) => s.trim()));
    else {
      const frozen = main.cases[i];
      assert.equal(r.id, frozen.id);
      for (const k of ['evidence', 'writes', 'requests', 'retrieved', 'finishes']) {
        assert.deepEqual(v[k], frozen[key][k]);
      }
    }
    const result = score(r, v.answer);
    assert.equal(result.exact, v.ok);
    return result;
  });
  assert.equal(checks.filter((v) => v.exact).length, correct[key]);
  assert.equal(checks.filter((v) => v.unique).length, unique[key]);
  console.log(key, 'strict', correct[key], 'diagnostic', unique[key], 'of 8');
}
console.log('RC6 questions with changed evidence', cases.filter((r, i) => r.candidate.evidence !== main.cases[i].candidate.evidence).length);
