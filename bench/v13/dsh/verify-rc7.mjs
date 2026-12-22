// Recompute the RC7 development replay alongside the archived RC6 first answers.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { score } from './diagnostic.mjs';

const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const digest = (s) => createHash('sha256').update(s).digest('hex');
const hash = (x) => digest(JSON.stringify(x, null, 2) + '\n');
const base = JSON.parse(read('new.json'));
const result = JSON.parse(read('rc7-replay.json'));
assert.equal(digest(read('diagnostic.mjs').replaceAll('\r\n','\n')), '5f120fa564f5bbd34ed9dce5df1add19ce2c1cb13e324cc5277738d1453eae76');
assert.equal(hash(base.cases), '95fd3d956ae4cc4d411e1187178301f50c46bfdaeb7b83786ec53f95fc3fd396');
assert.equal(hash(base.protocol), 'f77c6851477fadc4c1f11432610c85d50358aadfa3e4cf6cdc94bee7b1df188f');
assert.equal(base.archiveSha256.candidate, '4b449e3f5f3f3d74f8439dc23b1a0bbfe3c96dc29a0ff7c10563676c861572fb');
assert.equal(result.archiveSha256, '0ff49a3957cba7ddcef44cf2ed984002cc8a5f78a82779518bb9edd83b59c08e');
assert.equal(result.sourceProtocolSha256, hash(base.protocol));
assert.equal(hash(result), '2b3dabdf6e9ea6eee8d5dbcfaf396ee6aea4d3d09db1df00895442f62a943607');
assert.equal(result.sessions, 72);
assert.equal(result.cases.length, 24);

const outcomes = {};
for (const key of ['raw', 'infer', 'rc6', 'rc7']) {
  const rows = base.cases.map((c, i) => {
    const r = key === 'rc7' ? result.cases[i] : key === 'rc6' ? c.candidate : c[key];
    if (key === 'rc7') {
      assert.equal(r.id, c.id);
      assert(r.answer.trim() && typeof r.evidence === 'string' && typeof r.model === 'boolean');
    }
    const checked = score(c, r.answer);
    if (key !== 'rc7') assert.equal(checked.exact, r.ok);
    return { ...checked, category: c.category };
  });
  outcomes[key] = rows.map((r) => r.exact);
  const correct = (category) => rows.filter((r) => r.category === category && r.exact).length;
  console.log(key, {
    strict: rows.filter((r) => r.exact).length,
    diagnostic: rows.filter((r) => r.unique).length,
    people: correct('people'), time: correct('time'),
    quantity: correct('quantity'), abstention: correct('abstention'),
  });
}
for (const key of ['raw', 'infer', 'rc6']) {
  const a = outcomes.rc7;
  const b = outcomes[key];
  const wins = a.filter((v, i) => v && !b[i]).length;
  const losses = b.filter((v, i) => v && !a[i]).length;
  const n = wins + losses;
  let sum = 1, term = 1;
  for (let i = 1; i <= Math.min(wins, losses); i++) {
    term *= (n + 1 - i) / i;
    sum += term;
  }
  console.log('RC7 vs ' + key, { wins, losses, p: Math.min(1, 2 * sum / 2 ** n) });
}
