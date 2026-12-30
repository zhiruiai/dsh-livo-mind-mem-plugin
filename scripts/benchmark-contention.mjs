// node scripts/benchmark-contention.mjs [clients] [pairsPerClient] [report.json] [modes...]
// Closed loop: each session has at most one outstanding authenticated Web RPC.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { findDsh } from './dsh-cli.mjs';
import { withWeb } from './web-smoke.mjs';

const clients = Number(process.argv[2] ?? 8), pairs = Number(process.argv[3] ?? 40), warmup = 4;
const modes = process.argv.length > 5 ? process.argv.slice(5) : ['local', 'pq', 'off'];
for (const n of [clients, pairs]) assert(Number.isSafeInteger(n) && n > 0);
assert(modes.every((m) => ['off', 'local', 'pq', 'vault','dual'].includes(m)) && new Set(modes).size === modes.length);
const cli = await findDsh();
const archive = process.env.DSH_SMOKE_PACKAGE;
const source = archive ? 'file:' + resolve(archive) : 'link:' + fileURLToPath(new URL('../', import.meta.url));
const run = promisify(execFile);
const sha256 = archive && createHash('sha256').update(await readFile(archive)).digest('hex');
const report = { node: process.version, sha256, clients, pairs, warmup, stats: {} };

function summary(times) {
  const sorted = times.toSorted((a, b) => a - b);
  assert.equal(sorted.length, clients * pairs);
  const at = (p) => sorted[Math.ceil(sorted.length * p) - 1];
  return { n: times.length, p50Ms: at(.5), p95Ms: at(.95), samplesMs: times };
}

async function measure({ create, command }, vault) {
  const ids = [];
  for (let i = 0; i < clients; i++) ids.push(await create());
  assert.equal(new Set(ids).size, clients);
  const set = [], get = [];
  async function session(id, index, first, end) {
    for (let i = first; i < end; i++) {
      const key = '项目' + index + '记录' + i, value = '青瓷绿' + index + '号' + i;
      const start = performance.now();
      const saved = await command(id, 'set ' + key + ' = ' + value);
      const middle = performance.now();
      assert.equal(saved, vault ? 'Saved.' : 'Saved: ' + key);
      const result = await command(id, 'get ' + key);
      const stop = performance.now();
      assert.equal(result, vault ? 'Memory found. Read it with the local headless command.' : value);
      if (i >= warmup) {
        set.push(+(middle - start).toFixed(3));
        get.push(+(stop - middle).toFixed(3));
      }
    }
  }
  await Promise.all(ids.map((id, i) => session(id, i, 0, warmup)));
  const start = performance.now();
  await Promise.all(ids.map((id, i) => session(id, i, warmup, warmup + pairs)));
  const elapsedMs = performance.now() - start;
  return { elapsedMs: +elapsedMs.toFixed(3), rpcPerSec: +(2000 * clients * pairs / elapsedMs).toFixed(2),
    set: summary(set), get: summary(get) };
}

const root = await mkdtemp(join(tmpdir(), 'mindmem-load-'));
try {
  for (const mode of modes) {
    const cwd = join(root, mode), home = join(cwd, 'home'), patch = join(cwd, 'test.yml');
    await mkdir(cwd);
    const env = { ...process.env, DSH_HOME: home, pnpm_config_offline: 'true',
      DEEPSEEK_API_KEY: 'local-fixture-only', DEEPSEEK_BASE_URL: 'http://127.0.0.1:1' };
    const node = async (...args) => (await run(process.execPath, args,
      { cwd, env, windowsHide: true, timeout: 120000 })).stdout.trim();
    report.dsh ??= await node(cli, '--version');
    await node(cli, 'plugin', '--profile', 'web', 'add', source);
    const storage = join(home, 'profiles/web/node_modules/dsh-mind-mem-plugin/lib/memory/storage.js');
    const dbPath = join(cwd, 'memory.sqlite'), key = join(cwd, 'recovery.key');
    const dual = mode === 'dual', vault = mode === 'vault' || dual;
    const vaultPath = dual ? join(cwd, 'private.sqlite') : dbPath;
    const primary = dual ? 'pq' : mode;
    const password = vault ? randomBytes(24).toString('hex') : undefined;
    if (vault) {
      // Keep native bindings out of the disposable Windows profile in this process.
      const { storageCommand } = await import('../lib/memory/storage.js');
      const recovery = randomBytes(24).toString('hex');
      const ask = async use => Buffer.from(use === 'recovery' ? recovery : password);
      await storageCommand(['keygen', key, '--protected'], ask);
      await storageCommand(['init', vaultPath, 'vault', key], ask);
      if (dual) await storageCommand(['init', dbPath, primary, key], ask);
      await rm(key);
    } else {
      if (mode === 'pq') await node(storage, 'keygen', key);
      if (mode !== 'off') await node(storage, 'init', dbPath, mode, ...(mode === 'pq' ? [key] : []));
      if (mode === 'pq') await rm(key);
    }
    const config = { dbPath, encryption: { mode: primary }, ...(dual && {vaultPath}), reasoner: false, mind: false };
    await writeFile(patch, JSON.stringify([{ id: 'dsh-mind-mem-plugin', config }]));
    const stats = await withWeb({ cli, cwd, env, patch, password }, api => measure(api, vault));
    if (vault) {
      // A masked RPC confirms existence only. Check every actual value outside the timer.
      const { openProtected } = await import('../lib/memory/protected.js');
      const { db } = await openProtected(dbPath, primary, true, dual ? undefined : Buffer.from(password));
      try {
        const rows = new Map(db.prepare('SELECT key,value FROM mem_states').all().map(r => [r.key, r.value]));
        for (let c = 0; c < clients; c++) for (let i = 0; i < pairs + warmup; i++)
          assert.equal(rows.get('项目' + c + '记录' + i), '青瓷绿' + c + '号' + i);
      } finally {
        db.close();
      }
    }
    const bytes = await readFile(dbPath);
    assert.equal(bytes.includes(Buffer.from('青瓷绿')), mode === 'off');
    assert.equal(bytes.toString('ascii', 0, 15) === 'SQLite format 3', mode === 'off');
    report.stats[mode] = stats;
    console.log(mode, JSON.stringify(stats, (key, value) => key === 'samplesMs' ? undefined : value));
  }
  if (process.argv[4]) await writeFile(process.argv[4], JSON.stringify(report) + '\n', { flag: 'wx' });
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
