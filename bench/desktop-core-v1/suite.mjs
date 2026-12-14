import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const name = process.env.DESK_CORE_SUITE ?? 'desktop-core-v1';
assert.ok(
  ['desktop-core-v1', 'desktop-core-v2', 'desktop-core-v3', 'desktop-core-v4'].includes(name),
  'Unknown desktop suite',
);
export const suiteFile = (file) => new URL('../' + name + '/' + file, import.meta.url);

// A new candidate joins an already frozen evaluation. Bind its archive
// without changing the protocols used for the two earlier reference runs.
export async function verifyCandidate(archiveHash) {
  if (name === 'desktop-core-v1') return;
  const budgetBytes = await readFile(suiteFile('budget-protocol.json'));
  const budget = JSON.parse(budgetBytes);
  const lock = JSON.parse(await readFile(suiteFile(budget.candidateLock)));
  assert.equal(lock.budgetProtocolSha256, createHash('sha256').update(budgetBytes).digest('hex'));
  assert.equal(lock.candidateSha256, archiveHash);
}
