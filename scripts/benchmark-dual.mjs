// node scripts/benchmark-dual.mjs [rounds] [new-report.json] [--locked] [--local] [--control] [--desktop] [--gate]
// Compare identical reads in fresh DSH processes. No model or network required.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { storageCommand } from '../lib/memory/storage.js';
import { findDsh } from './dsh-cli.mjs';
import { startVault } from './vault.mjs';
import { openDesktop } from './desktop.mjs';

const [count = '20', output] = process.argv
  .slice(2)
  .filter((arg) => !['--locked', '--local', '--control', '--desktop', '--gate'].includes(arg));
const primary = process.argv.includes('--local') ? 'local' : 'pq';
const rounds = Number(count);
assert(Number.isSafeInteger(rounds) && rounds > 0);
const modes = [primary, 'dual'];
if (process.argv.includes('--locked')) modes.push('locked');
if (process.argv.includes('--control')) modes.push('control');
const gate = process.argv.includes('--gate');
if (gate) assert(rounds >= 20 && primary === 'pq' && modes.includes('control'));
const project = fileURLToPath(new URL('../', import.meta.url));
const cli = await findDsh();
const archive = process.env.DSH_SMOKE_PACKAGE;
const sha256 = archive
  ? createHash('sha256')
      .update(await readFile(archive))
      .digest('hex')
  : null;
const cwd = await mkdtemp(join(tmpdir(), 'mindmem-cold-'));
const env = {
  ...process.env,
  DSH_HOME: join(cwd, 'home'),
  MINDMEM_BENCH_DUAL: '1',
  pnpm_config_offline: 'true',
  DEEPSEEK_API_KEY: 'local-fixture-only',
  DEEPSEEK_BASE_URL: 'http://127.0.0.1:1',
};
delete env.MINDMEM_UNLOCK_FD;
delete env.MINDMEM_DUAL;
delete env.MINDMEM_DESKTOP;
delete env.MINDMEM_START_VAULT;
const run = (...args) =>
  promisify(execFile)(process.execPath, [cli, ...args], {
    cwd,
    env,
    timeout: 180000,
    windowsHide: true,
  });
const password = Buffer.from(randomBytes(24).toString('hex'));
const patch = (mode) =>
  join(cwd, mode === primary || mode === 'control' ? 'single.yml' : 'dual.yml');
const imports = ['--import', new URL('./benchmark-open.mjs', import.meta.url).href];
const args = [
  ...imports,
  cli,
  'headless',
  '--patch',
  join(project, 'headless-admin.patch.yml'),
  '--patch',
];
let calls = 0;
async function turn(mode, task, expected) {
  const unlock = mode === 'dual';
  const start = performance.now();
  const child = unlock
    ? startVault(
        { cli, patch: patch(mode), cwd, env, capture: true, imports },
        password,
        '/mindmem ' + task,
      )
    : spawn(process.execPath, [...args, patch(mode), '-'], {
        cwd,
        env,
        windowsHide: true,
        timeout: 90000,
        stdio: 'pipe',
      });
  const dispatched = performance.now() - start;
  let firstOutput, exited;
  child.stdout.once('data', () => {
    firstOutput = performance.now() - start;
  });
  child.once('exit', () => {
    exited = performance.now() - start;
  });
  const out = [],
    err = [];
  child.stdout.on('data', (b) => out.push(b));
  child.stderr.on('data', (b) => err.push(b));
  if (!unlock) child.stdin.on('error', () => {}).end('/mindmem ' + task);
  const [code] = await once(child, 'close');
  const wall = performance.now() - start;
  assert.equal(code, 0, mode + ': ' + Buffer.concat(err).toString().slice(-500));
  assert.equal(Buffer.concat(out).toString().trim(), expected);
  const times = (await readFile(join(cwd, 'opens.jsonl'), 'utf8')).trim().split('\n');
  assert.equal(times.length, ++calls, 'Expected one completed plugin open per DSH process');
  const { origin, ...sample } = JSON.parse(times.at(-1));
  // Align the child's relative clock only for attribution. Wall time uses the parent clock.
  const launch = origin - (performance.timeOrigin + start);
  assert([launch, firstOutput, exited].every(Number.isFinite));
  assert(sample.open > 0 && sample.open <= sample.ready && sample.ready <= wall);
  if (sample.connections !== undefined) {
    assert.equal(sample.connections, unlock ? 2 : 1);
    assert(sample.primaryAt >= sample.preOpen && sample.primaryAt <= sample.ready);
    if (unlock) assert(sample.vaultAt > 0 && sample.vaultAt <= sample.preparedAt);
    else assert.equal(sample.vaultAt, undefined);
    sample.toPrimary = launch + sample.primaryAt;
  }
  if (unlock) recordUnlock(sample, child.setupMs);
  else assert.equal(sample.prepare, undefined);
  return { ...sample, dispatched, launch, firstOutput, exited, wall };
}

function recordUnlock(sample, setupMs) {
  assert(sample.prepare > 0 && sample.prepare <= sample.ready && sample.primary > 0);
  sample.slack = sample.preOpen - sample.preparedAt;
  assert(Number.isFinite(sample.slack));
  sample.residual = sample.open - sample.primary;
  assert(sample.residual >= 0);
  if (sample.sent !== undefined) {
    const { start, sent, back, preparedAt, preOpen } = sample;
    assert(start <= sent && sent <= back && back <= preparedAt);
    sample.setup = setupMs;
    sample.dispatch = Math.min(sent, preOpen) - start;
    sample.finish = Math.max(0, Math.min(preparedAt, preOpen) - back);
    // Count synchronous preload work before plugin open, then the entire
    // activation outside this process's primary open. Never subtract OS noise.
    sample.blocking = sample.setup + sample.dispatch + sample.finish + sample.residual;
    assert(sample.dispatch >= 0 && Number.isFinite(sample.blocking));
  }
}

const ms = (value) => +value.toFixed(3);
function summarize(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const at = (p) => ms(sorted[Math.ceil(sorted.length * p) - 1]);
  return { n: values.length, p50Ms: at(0.5), p95Ms: at(0.95), maxMs: at(1) };
}

async function desktop(repeat, round) {
  const powerMonitor = new EventEmitter();
  const secret = Buffer.from(password);
  const start = performance.now();
  const host = await openDesktop(
    { cli, cwd, env, imports, patch: patch('dual'), powerMonitor },
    secret,
  );
  const startupMs = performance.now() - start;
  const times = { primary: [], vault: [], write: [] };
  try {
    assert(secret.every((byte) => byte === 0));
    const check = async (key, task, expected) => {
      const at = performance.now();
      const answer = await host.command(task);
      times[key].push(performance.now() - at);
      assert(answer.kind === 'success' && answer.text === expected, 'Incorrect desktop reply');
    };
    for (let i = 0; i < repeat; i++) {
      await check('primary', 'get 标记色', '青瓷绿');
      const value = '月白' + round + '-' + i;
      await check('write', 'vault set 新样本 = ' + value, 'Saved.');
      await check('vault', 'vault get 新样本', value);
    }
    if (repeat > 1) {
      await assert.rejects(host.command('get a\nget b'));
      assert.equal((await host.command('lock')).kind, 'success');
      assert.equal((await host.command('vault get 新样本')).kind, 'error');
      assert.equal((await host.command('get 标记色')).text, '青瓷绿');
      powerMonitor.emit('lock-screen');
      await assert.rejects(host.command('get 标记色'));
    }
  } finally {
    const code = await host.close();
    if (repeat === 1) assert.equal(code, 0, 'Desktop did not shut down cleanly');
  }
  const opens = (await readFile(join(cwd, 'opens.jsonl'), 'utf8')).trim().split('\n');
  assert.equal(opens.length, ++calls);
  const activation = JSON.parse(opens.at(-1));
  assert.equal(activation.connections, 2);
  assert.equal(powerMonitor.listenerCount('lock-screen'), 0);
  assert(activation.vaultAt <= activation.preparedAt && activation.primaryAt <= activation.ready);
  recordUnlock(activation, host.setupMs);
  return { startupMs, activation, times };
}

try {
  const dbPath = join(cwd, 'primary.sqlite'),
    vaultPath = join(cwd, 'private.sqlite');
  for (const [mode, path] of [
    [primary, dbPath],
    ['vault', vaultPath],
  ]) {
    const file = path + '.key',
      recovery = randomBytes(24).toString('hex');
    const ask = async (use) => Buffer.from(use === 'recovery' ? recovery : password);
    if (mode === 'local') await storageCommand(['init', path, mode]);
    else {
      await storageCommand(['keygen', file, '--protected'], ask);
      await storageCommand(['init', path, mode, file], ask);
      await rm(file);
    }
    const config = {
      dbPath,
      encryption: { mode: primary },
      ...(mode === 'vault' && { vaultPath }),
    };
    await writeFile(patch(mode), JSON.stringify([{ id: 'dsh-mind-mem-plugin', config }]));
  }
  const dsh = (await run('--version')).stdout.trim();
  await run(
    'plugin',
    '--profile',
    'headless',
    'add',
    archive ? 'file:' + resolve(archive) : 'link:' + project,
  );
  // The same file has two different primary role scopes. Seed both via the host.
  for (const mode of [primary, 'dual']) await turn(mode, 'set 标记色 = 青瓷绿', 'Saved: 标记色');
  await turn('dual', 'vault set 私人样本 = 月白', 'Saved.');
  await turn('dual', 'vault get 私人样本', '月白');
  const samples = [],
    stats = {};
  for (let i = 0; i < rounds; i++) {
    const row = {};
    // Mirror each pair of rounds, rotating the starting mode for 3+ arms.
    const offset = modes.length > 2 ? Math.floor(i / 2) % modes.length : 0;
    const order = [...modes.slice(offset), ...modes.slice(0, offset)];
    for (const mode of i % 2 ? order.reverse() : order) {
      row[mode] = await turn(mode, 'get 标记色', '青瓷绿');
    }
    samples.push(row);
    console.error('DSH cold round', i + 1, '/', rounds);
  }
  await turn('dual', 'vault get 私人样本', '月白');
  const desktops = [];
  if (process.argv.includes('--desktop')) {
    for (let i = 0; i < rounds; i++) {
      desktops.push(await desktop(i === rounds - 1 ? rounds : 1, i));
      console.error('DSH desktop round', i + 1, '/', rounds);
    }
    stats['desktop.startup'] = summarize(desktops.map((d) => d.startupMs));
    stats['desktop.blocking'] = summarize(desktops.map((d) => d.activation.blocking));
    for (const [key, values] of Object.entries(desktops.at(-1).times))
      stats['desktop.' + key] = summarize(values);
  }
  stats['dual.prepare'] = summarize(samples.map((r) => r.dual.prepare));
  stats['dual.slack'] = summarize(samples.map((r) => r.dual.slack));
  stats['dual.residual'] = summarize(samples.map((r) => r.dual.residual));
  if (samples.some((r) => r.dual.blocking !== undefined)) {
    for (const key of ['setup', 'dispatch', 'finish', 'blocking']) {
      const values = samples.map((r) => r.dual[key]);
      assert(values.every(Number.isFinite));
      stats['dual.' + key] = summarize(values);
    }
  }
  // Keep the full wall comparison even for archives without SQLite diagnostics.
  const sqlite = samples[0][primary].connections ? ['toPrimary'] : [];
  for (const metric of [
    'dispatched',
    'launch',
    'preOpen',
    ...sqlite,
    'open',
    'ready',
    'firstOutput',
    'exited',
    'wall',
  ]) {
    for (const mode of modes)
      stats[metric + '.' + mode] = summarize(samples.map((r) => r[mode][metric]));
    stats[metric + '.pairedDelta'] = summarize(
      samples.map((r) => r.dual[metric] - r[primary][metric]),
    );
    if (modes.includes('control'))
      stats[metric + '.controlDelta'] = summarize(
        samples.map((r) => r.control[metric] - r[primary][metric]),
      );
  }
  const report = {
    node: process.version,
    os: process.platform,
    dsh,
    sha256,
    primary,
    rounds,
    desktops,
    stats,
    samples,
  };
  if (output) await writeFile(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.table(stats);
  if (gate) {
    assert(samples.every((r) => r.dual.connections === 2 && r[primary].connections === 1));
    for (const group of [samples.map((r) => r.dual), desktops.map((d) => d.activation)]) {
      if (!group.length) continue;
      assert(group.every((t) => Number.isFinite(t.blocking)));
      assert(group.every((t) => t.slack >= 0), 'Late preparation requires a separate overlap analysis');
      assert(
        group.filter((t) => t.blocking <= 50).length >= Math.ceil(group.length * 0.95),
        'Unlock blocking P95 exceeds 50 ms or missing',
      );
    }
  }
} finally {
  password.fill(0);
  await rm(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
