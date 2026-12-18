import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import manifest from 'dsh-mind-mem-plugin/package.json' with { type: 'json' };

const script = fileURLToPath(new URL('../scripts/production-check.mjs', import.meta.url));

test('offline recovery drill cleans up and emits only aggregate results', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'mindmem-drill-test-'));
  t.after(() => rmdirSync(root));
  const run = (temp) =>
    spawnSync(process.execPath, ['--no-warnings', script], {
      env: { ...process.env, TMPDIR: temp, TMP: temp, TEMP: temp },
      windowsHide: true,
      encoding: 'utf8',
      timeout: 60_000,
    });
  const info = {
    version: manifest.version,
    node: process.version,
    sqlite: process.versions.sqlite,
  };
  const result = run(root);
  assert.equal(result.status, 0, result.stderr);
  const { racingReads, elapsedMs, ...summary } = JSON.parse(result.stdout);
  assert.ok(racingReads > 0 && elapsedMs > 0);
  assert.deepEqual(summary, {
    ...info,
    ok: true,
    readers: 3,
    committedRounds: 8,
    staleSnapshotRejected: true,
    liveIntegrity: 'ok',
    restoredIntegrity: 'ok',
    delayedWriteBlocked: true,
  });

  const failed = run(join(root, 'missing'));
  assert.equal(failed.status, 1);
  assert.equal(failed.stdout, '');
  assert.deepEqual(JSON.parse(failed.stderr), { ...info, ok: false, stage: 'setup' });
  assert.deepEqual(readdirSync(root), []);
});
