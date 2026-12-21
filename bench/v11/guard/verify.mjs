import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const hash = (value) =>
  createHash('sha256')
    .update(JSON.stringify(value, null, 2) + '\n')
    .digest('hex');
const { cases, protocol, sessions, correct } = JSON.parse(
  readFileSync(new URL('results.json', import.meta.url)),
);
assert.equal(cases.length, 16);
assert.equal(new Set(cases.map((r) => r.id)).size, 16);
assert.equal(sessions, 48);
const previous = readFileSync(new URL('../holdout.json', import.meta.url), 'utf8').replaceAll(
  '\r\n',
  '\n',
);
assert.equal(createHash('sha256').update(previous).digest('hex'), protocol.source24Sha256);
const original = JSON.parse(previous).cases;
for (const { id, text, query, gold, rc3 } of cases.filter((c) => c.category !== 'negative')) {
  const row = original.find((c) => c.id === id);
  assert.deepEqual({ text, query, gold }, { text: row.text, query: row.query, gold: row.gold });
  assert.equal(rc3.answer, row.rc2.answer, id);
}
assert.equal(
  hash(cases.map(({ id, category, text, query }) => ({ id, category, text, query }))),
  protocol.casesSha256,
);
assert.equal(
  hash(Object.fromEntries(cases.map(({ id, gold }) => [id, gold]))),
  protocol.goldSha256,
);
for (const [category, count] of [
  ['people', 6],
  ['abstention', 6],
  ['negative', 4],
]) {
  const rows = cases.filter((r) => r.category === category);
  assert.equal(rows.length, count);
  for (const { id, gold, rc3 } of rows) {
    const match = new RegExp('^(?:' + gold.pattern + ')$', 'u');
    assert(match.test(gold.answer) && !match.test(''));
    assert.equal(match.test(rc3.answer.trim()), rc3.ok, id);
  }
  assert.equal(rows.filter((r) => r.rc3.ok).length, correct[category]);
  console.log(category, correct[category], '/', count);
}
