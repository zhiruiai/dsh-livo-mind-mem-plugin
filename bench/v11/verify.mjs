// Offline verification of published answers and pre-scoring input hashes. No model calls.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const hash = (value) =>
  createHash('sha256')
    .update(JSON.stringify(value, null, 2) + '\n')
    .digest('hex');
for (const [label, count] of [
  ['unseen', 16],
  ['holdout', 24],
  ['replay', 36],
]) {
  const data = JSON.parse(readFileSync(new URL('./' + label + '.json', import.meta.url)));
  const { cases, protocol } = data;
  assert.equal(data.label, label);
  assert.equal(cases.length, count);
  assert.equal(new Set(cases.map((r) => r.id)).size, count);
  assert.equal(hash(protocol), data.protocolSha256);
  assert.equal(
    hash(cases.map(({ id, category, text, query }) => ({ id, category, text, query }))),
    protocol.casesSha256,
  );
  assert.equal(
    hash(Object.fromEntries(cases.map(({ id, gold }) => [id, gold]))),
    protocol.goldSha256,
  );
  const hits = {};
  const reference = label === 'unseen' ? ['mem0', 'v1'] : ['mem0', 'v1', 'rc1'];
  assert.equal(data.sessions, count * (1 + 3 * reference.length));
  for (const key of [...reference, 'rc2']) {
    hits[key] = cases.map((r) => {
      const test = new RegExp('^(?:' + r.gold.pattern + ')$', 'u');
      assert(test.test(r.gold.answer) && !test.test(''));
      const correct = test.test(r[key].answer.trim());
      assert.equal(correct, r[key].ok, r.id + ' / ' + key);
      return correct;
    });
    assert.equal(hits[key].filter(Boolean).length, data.correct[key]);
  }
  console.log(label, count, data.correct);
  if (label === 'unseen') {
    const answerable = cases.filter((row) => row.category !== 'abstention');
    const complete = answerable.filter((row) =>
      row.text.every((s) => row.rc2.evidence.includes(s)),
    );
    assert.equal(answerable.length, 12);
    assert.equal(complete.length, 8);
    assert.equal(answerable.filter((row) => row.rc2.ok).length, 0);
    console.log(
      'RC2 answerable questions with both originals injected',
      complete.length,
      '/',
      answerable.length,
    );
  }
  for (const base of reference) {
    const won = hits.rc2.filter((x, i) => x && !hits[base][i]).length;
    const lost = hits[base].filter((x, i) => x && !hits.rc2[i]).length;
    const n = won + lost;
    let total = 1,
      term = 1;
    for (let i = 1; i <= Math.min(won, lost); ++i) {
      term *= (n + 1 - i) / i;
      total += term;
    }
    console.log('rc2 vs ' + base, { won, lost, p: Math.min(1, (2 * total) / 2 ** n) });
  }
}
