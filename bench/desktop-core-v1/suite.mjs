import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const name = process.env.DESK_CORE_SUITE ?? 'desktop-core-v1';
assert.ok(/^desktop-core-v(?:[1-9]|1[0-7])$/u.test(name), 'Unknown desktop suite');
export const suiteFile = (file) => new URL('../' + name + '/' + file, import.meta.url);

// Stop before opening a model connection. The key never enters a prompt.
export async function preflight(protocol) {
  if (!protocol.shortAnswerInstruction) return;
  const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const input = await readFile(suiteFile('cases.json'));
  const key = await readFile(suiteFile('gold.json'));
  assert.equal(hash(input), protocol.casesSha256);
  assert.equal(hash(key), protocol.goldSha256);
  const cases = JSON.parse(input);
  const labels = JSON.parse(key);
  assert.equal(cases.length, protocol.cases);
  assert.equal(Object.keys(labels).length, cases.length);
  assert.equal(new Set(cases.map((row) => row.id)).size, cases.length);
  const failures = [];
  for (const { id, text, query } of cases) {
    assert.equal(text.length, protocol.writesEach);
    assert.ok(query.trim() && text.every((s) => s.trim()));
    const { pattern, answer } = labels[id];
    const match = new RegExp('^(?:' + pattern + ')$', 'u');
    if (!match.test(answer) || match.test('') || match.test('任意无关答案')) failures.push(id);
  }
  assert.deepEqual(failures, [], 'Invalid canonical answers or patterns: ' + failures.join(', '));
}

// A new candidate joins an already frozen evaluation. Bind its archive
// without changing the protocols used for the two earlier reference runs.
export async function verifyCandidate(archiveHash) {
  if (name === 'desktop-core-v1') return;
  if (/^desktop-core-v(?:[6-9]|1[0-7])$/u.test(name)) {
    const lock = JSON.parse(await readFile(suiteFile('candidate-lock.json')));
    const protocol = await readFile(suiteFile('protocol.json'));
    assert.equal(lock.protocolSha256, createHash('sha256').update(protocol).digest('hex'));
    assert.equal(lock.candidateSha256, archiveHash);
    return;
  }
  const budgetBytes = await readFile(suiteFile('budget-protocol.json'));
  const budget = JSON.parse(budgetBytes);
  const lock = JSON.parse(await readFile(suiteFile(budget.candidateLock)));
  assert.equal(lock.budgetProtocolSha256, createHash('sha256').update(budgetBytes).digest('hex'));
  assert.equal(lock.candidateSha256, archiveHash);
}
