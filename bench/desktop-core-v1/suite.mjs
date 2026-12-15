import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const name = process.env.DESK_CORE_SUITE ?? 'desktop-core-v1';
assert.ok(/^desktop-core-v[1-8]$/u.test(name), 'Unknown desktop suite');
export const suiteFile = (file) => new URL('../' + name + '/' + file, import.meta.url);

// A new candidate joins an already frozen evaluation. Bind its archive
// without changing the protocols used for the two earlier reference runs.
export async function verifyCandidate(archiveHash) {
  if (name === 'desktop-core-v1') return;
  if (['desktop-core-v6', 'desktop-core-v7', 'desktop-core-v8'].includes(name)) {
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
