// Analyze recorded first answers with Node.js 24. Does not call any model.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { score } from './diagnostic.mjs';

const file = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const hash = (obj) => sha(JSON.stringify(obj, null, 2) + '\n');
const diagnostic = '5f120fa564f5bbd34ed9dce5df1add19ce2c1cb13e324cc5277738d1453eae76';
assert.equal(sha(file('diagnostic.mjs').replaceAll('\r\n', '\n')), diagnostic);
const pins = {
  "archives": {
    "rc5": "47076ec679875afaf13617ebdb463135aaeb334a152d6884b83016fc09459673",
    "candidate": "4b449e3f5f3f3d74f8439dc23b1a0bbfe3c96dc29a0ff7c10563676c861572fb"
  },
  "reports": {
    "new": {
      "protocol": "f77c6851477fadc4c1f11432610c85d50358aadfa3e4cf6cdc94bee7b1df188f",
      "baseline": "2202066db1928e26fc6e22ed611ed56ba31557834e45f4ba0379f4783087af52",
      "candidate": "eb841077a8fd92381b75220fc7df1d6298373b1e8908a77c2511f11ed0b5a451",
      "mem0": "59a1742d708fdc9a01b51397065abfec665b242fe6ae90897450e805b4e54185"
    },
    "changes": {
      "protocol": "f725c9f1463691973ff0dbb1e4cee519e6d1005ebf282e3af91a44cbb87f2c02",
      "baseline": "9333e080e78c4c766f199e021e7c905ec8b632d345fba042fcfd7e504c2bab83",
      "candidate": "55fce9718177edec726c77d579fbce108c288642f36c5d3fc66b32e08fa72da1",
      "mem0": "946692ad587c0cfb68ceaf3bf3e8a805e6329d1a8e0527f44957636720e1960f"
    },
    "old-new": {
      "protocol": "b673b8de6f63b9a42ca11a634e285dbc965e105dd56a3b3df8e6ca1a71dacf35",
      "baseline": "94f1b47ed296e9e1ca6c23bfc291c3f2de1eb4fcabae8e7a7900fa0a76c38700",
      "candidate": "a2521cecb5124aef6c9a603cafe2928b55102eb680df1a8d9d976f87ba69f9b8",
      "mem0": "4533690841ada22648f5701a0a2abeccf36a8ed4e70f67f7fc5ac903fd2a349a"
    },
    "old-changes": {
      "protocol": "b14c1026b9570a7236691a4f7b3a2324e074c97ac7cf34f12cc77a9534354b48",
      "baseline": "7b52c50c64f962a11c2014234bdc72037b01f35013eb2a33a297574725ef3c62",
      "candidate": "e0798fae4992ec6254be047bb7b28ea9cca12aa962e58970fecd3ea3b6b3bc4a",
      "mem0": "349c37f5b9cf1a61d3f2c45a69b00b9f3fcd892b5fd3763a8f85cb02682e7177"
    }
  }
};
const groups = ['raw', 'infer', 'rc5', 'candidate'];

function compare(candidate, reference) {
  const wins = candidate.filter((v, i) => v && !reference[i]).length;
  const losses = reference.filter((v, i) => v && !candidate[i]).length;
  const n = wins + losses;
  let term = 1;
  let sum = 1;
  for (let k = 1; k <= Math.min(wins, losses); k++) {
    term *= (n + 1 - k) / k;
    sum += term;
  }
  return { wins, losses, p: Math.min(1, 2 * sum / 2 ** n) };
}

let sessions = 0;
for (const [label, audit] of Object.entries(pins.reports)) {
  const data = JSON.parse(file(label + '.json'));
  const { protocol, cases, mem0 } = data;
  const count = label.endsWith('changes') ? 8 : 24;
  const writes = count === 8 ? 3 : 2;
  assert.deepEqual(data.archiveSha256, pins.archives);
  assert.equal(data.label, label);
  assert.equal(cases.length, count);
  assert.equal(new Set(cases.map((r) => r.id)).size, count);
  assert.equal(protocol.cases, count);
  assert.equal(protocol.writesEach, writes);
  assert.equal(hash(protocol), audit.protocol);
  assert.equal(data.protocolSha256, audit.protocol);
  assert.equal(hash(cases.map(({ candidate, ...row }) => row)), audit.baseline);
  assert.equal(hash(cases.map((r) => r.candidate)), audit.candidate);
  assert.equal(hash(cases.map(({ id, category, text, query }) => ({ id, category, text, query }))), protocol.casesSha256);
  assert.equal(hash(Object.fromEntries(cases.map((r) => [r.id, r.gold]))), protocol.goldSha256);
  assert.equal(hash(mem0), audit.mem0);
  assert.equal(data.sessions, count * (2 * writes + 4));
  if (!label.startsWith('old-')) assert.equal(protocol.fingerprints['./diagnostic.mjs'], diagnostic);
  sessions += data.sessions;
  const exact = {};
  console.log(label, 'strict / diagnostic, out of', count);
  for (const key of groups) {
    const known = cases.filter((r) => r.category !== 'abstention');
    const checks = cases.map((r) => {
      const row = r[key];
      assert(row.answer.trim() && typeof row.model === 'boolean');
      assert.equal(r.text.length, writes);
      if (key === 'raw' || key === 'infer') {
        assert.equal(row.writes.length, writes);
        assert(row.writes.every((n) => Number.isSafeInteger(n) && n >= 0));
        assert([0, 1, 2].includes(row.retrieved));
        assert(row.retrieved ? row.evidence.startsWith('相关历史记录：\n') : !row.evidence);
        if (key === 'raw') assert(row.requests === 0 && row.writes.every((n) => n > 0));
        else assert(row.requests >= writes && row.finishes.length === row.requests && row.finishes.every((s) => s === 'stop'));
      } else assert(row.writeReplies.length === writes && row.writeReplies.every((v) => v.trim()));
      const check = score(r, row.answer);
      assert.equal(check.exact, row.ok);
      assert(score(r, r.gold.answer).exact && !score(r, '').exact);
      return check;
    });
    exact[key] = checks.map((c) => c.exact);
    assert.equal(exact[key].filter(Boolean).length, data.correct[key]);
    assert.equal(checks.filter((c) => c.unique).length, data.unique[key]);
    if (mem0[key]) {
      const m = mem0[key];
      const add = cases.flatMap((r) => r[key].writes);
      assert.equal(m.writes, add.length);
      assert.equal(m.addResults, add.reduce((a, b) => a + b));
      assert.equal(m.emptyWrites, add.filter((n) => !n).length);
      assert.equal(m.searches, count);
      assert.equal(m.retrieved, cases.reduce((a, r) => a + r[key].retrieved, 0));
      assert.equal(m.emptySearches, cases.filter((r) => !r[key].retrieved).length);
      assert.equal(m.llmCalls, cases.reduce((a, r) => a + r[key].requests, 0));
      for (const k of ['failed', 'httpErrors', 'truncated']) assert.equal(m[k], 0);
    }
    console.log(' ', key, data.correct[key], '/', data.unique[key],
      'answerable', known.filter((r) => r[key].ok).length + '/' + known.length);
  }
  for (const key of groups.slice(0, 3)) console.log('  candidate vs', key, compare(exact.candidate, exact[key]));
}
assert.equal(sessions, 544);
console.log('Sessions, including archived records', sessions);
