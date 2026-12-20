import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('release verification rejects the wrong bytes before installation, without echoing arguments', () => {
  const cli = fileURLToPath(new URL('../scripts/accept-release.mjs', import.meta.url));
  const input = fileURLToPath(import.meta.url);
  const reply = spawnSync(process.execPath, [cli, input, '0'.repeat(64)], {
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(reply.status, 1);
  assert.equal(reply.stderr, '');
  assert.deepEqual(JSON.parse(reply.stdout), { ok: false, stage: 'checksum' });
});
