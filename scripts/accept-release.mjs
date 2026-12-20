// Run with a trusted artifact digest supplied separately by the operator.
// Never install into a live profile, and never echo subprocess output.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let stage = 'arguments';
function invoke(program, args, cwd, env) {
  const result = spawnSync(program, args, {
    cwd,
    env,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 360_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  assert.equal(result.status, 0);
  return result.stdout.trim();
}

function accept() {
  const [file, digest] = process.argv.slice(2);
  assert(process.argv.length === 4 && /^[0-9a-f]{64}$/iu.test(digest));
  stage = 'checksum';
  const bytes = readFileSync(file);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  assert.equal(sha256, digest.toLowerCase());
  stage = 'runtime';
  assert(Number(process.versions.node.split('.')[0]) >= 24);
  const dir = mkdtempSync(join(tmpdir(), 'mindmem-accept-'));
  try {
    // Use the verified bytes for every step, even if the original path changes.
    const archive = join(dir, 'release.tgz');
    writeFileSync(archive, bytes, { flag: 'wx', mode: 0o600 });
    const env = { ...process.env, DSH_HOME: join(dir, 'home'), DSH_SMOKE_PACKAGE: archive };
    stage = 'extract';
    invoke('tar', ['-xzf', archive], dir, env);
    const pkg = join(dir, 'package');
    const manifest = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'));
    assert.equal(manifest.name, 'dsh-mind-mem-plugin');
    const run = (script) =>
      invoke(
        process.execPath,
        ['--no-global-search-paths', 'scripts/' + script + '.mjs'],
        pkg,
        env,
      );
    stage = 'storage';
    const health = JSON.parse(run('production-check'));
    assert(
      health.ok &&
        health.version === manifest.version &&
        health.liveIntegrity === 'ok' &&
        health.restoredIntegrity === 'ok' &&
        health.staleSnapshotRejected &&
        health.delayedWriteBlocked,
    );
    stage = 'headless';
    assert.match(run('harness-smoke'), /^PASS:/mu);
    stage = 'web';
    const web = /^PASS DSH ([^:\r\n]+):/mu.exec(run('web-smoke'));
    assert(web);
    stage = 'cleanup';
    return {
      ok: true,
      sha256,
      version: manifest.version,
      dsh: web[1],
      headless: true,
      web: true,
      health,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}
try {
  console.log(JSON.stringify(accept()));
} catch {
  console.log(JSON.stringify({ ok: false, stage }));
  process.exitCode = 1;
}
