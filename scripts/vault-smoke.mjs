// Real DSH, fresh profiles, no model. Only synthetic values enter this test.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { storageCommand } from '../lib/memory/storage.js';
import { findDsh } from './dsh-cli.mjs';
import { startVault } from './vault.mjs';
import { withWeb } from './web-smoke.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const cli = await findDsh();
const cwd = await mkdtemp(join(tmpdir(), 'mindmem-vault-'));
const env = {
  ...process.env,
  DSH_HOME: join(cwd, 'home'),
  DEEPSEEK_API_KEY: 'fixture-only',
  DEEPSEEK_BASE_URL: 'http://127.0.0.1:1',
};
const run = (...args) =>
  promisify(execFile)(process.execPath, [cli, ...args], {
    cwd,
    env,
    timeout: 90000,
    windowsHide: true,
  });
const password = randomBytes(20).toString('hex'),
  recovery = randomBytes(20).toString('hex');
const patch = join(cwd, 'vault.yml');
const dbPath = join(cwd, 'memory.sqlite'),
  logs = join(cwd, 'sessions');
const key = '月桂项目颜色',
  value = '青瓷绿试色样本';
const wrong = randomBytes(20).toString('hex');
const privateData = [password, wrong, recovery, key, value, 'AGE-SECRET-KEY-'];
function clean(bytes, source) {
  assert(!privateData.some((x) => bytes.includes(x)), 'Sensitive data found in ' + source);
}

async function headless(task, pass = password) {
  const child = startVault({ cli, patch, cwd, env, capture: true }, pass, '/mindmem ' + task);
  const out = [],
    err = [];
  child.stdout.on('data', (b) => out.push(b));
  child.stderr.on('data', (b) => err.push(b));
  const status = await new Promise((done) => child.once('close', done));
  const stderr = Buffer.concat(err).toString();
  clean(stderr, 'DSH stderr');
  const text = Buffer.concat(out).toString().trim();
  if (pass === password)
    assert.equal(
      status,
      0,
      privateData.reduce((s, x) => s.replaceAll(x, '[fixture]'), stderr + text).slice(-700),
    );
  else {
    clean(text, 'failed unlock');
    assert(status > 0, 'wrong password must fail');
  }
  return text;
}

async function checkFiles(expected) {
  let records = '';
  for (const entry of await readdir(logs, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) records += await readFile(join(entry.parentPath, entry.name), 'utf8');
  }
  clean(records, 'DSH session files');
  const receipts = records.match(/command\/done/g)?.length ?? 0;
  if (receipts < expected) return receipts;
  assert(
    records.includes('Private command completed.') &&
      records.match(/command\/run/g)?.length >= expected,
    'Missing persisted command receipts',
  );
  assert(
    records.includes('Saved.') && records.includes('Memory found.'),
    'Missing persisted Web receipts',
  );
  for (const file of await readdir(cwd)) {
    if (file.startsWith('memory.sqlite'))
      clean(await readFile(join(cwd, file)), 'SQLite or sidecar');
  }
  return receipts;
}

try {
  const file = join(cwd, 'recovery');
  const reader = async (use) => Buffer.from(use === 'recovery' ? recovery : password);
  await storageCommand(['keygen', file, '--protected'], reader);
  await storageCommand(['init', dbPath, 'vault', file], reader);
  await rm(file);
  const config = { dbPath, encryption: { mode: 'vault' }, idleLockSeconds: 3 };
  await writeFile(
    patch,
    JSON.stringify([
      { id: 'dsh-mind-mem-plugin', config },
      { id: 'session-persistence-jsonl', config: { root: logs, compression: 'none' } },
    ]),
  );
  const archive = process.env.DSH_SMOKE_PACKAGE;
  for (const p of ['headless', 'web'])
    await run(
      'plugin',
      '--profile',
      p,
      'add',
      archive ? 'file:' + resolve(archive) : 'link:' + project,
    );
  assert.equal(await headless('set ' + key + ' = ' + value), 'Saved: ' + key);
  assert.equal(await headless('get ' + key), value);
  await headless('get ' + key, wrong);
  const timings = { set: [], get: [] };
  const web = { cli, cwd, env, patch, password };
  for (const manual of [true, false])
    await withWeb(web, async ({ create, command, rpc }) => {
      const id = await create();
      if (manual) {
        for (let i = 0; i < 65; i++) {
          for (const [verb, line, expected] of [
            ['set', 'set ' + key + i + ' = ' + value + i, 'Saved.'],
            ['get', 'get ' + key + i, 'Memory found. Read it with the local headless command.'],
          ]) {
            const start = performance.now();
            assert.equal(await command(id, line), expected);
            if (i >= 5) timings[verb].push(performance.now() - start);
          }
        }
        for (const file of await readdir(cwd))
          if (file.startsWith('memory.sqlite'))
            clean(await readFile(join(cwd, file)), 'live SQLite');
        assert.match(await command(id, 'lock'), /locked/);
      } else {
        assert.equal(await command(id, 'set ' + key + ' = ' + value), 'Saved.');
        await sleep(3300);
      }
      const { result } = await rpc('commands/execute', {
        agentId: id,
        line: '/mindmem get ' + key,
        submittedAttachments: [],
      });
      assert.equal(result.kind, 'error');
      assert.match(result.text, /locked/);
      // DSH drains JSONL asynchronously. Wait before Windows terminates the host.
      const expected = manual ? 134 : 136;
      const deadline = Date.now() + 10000;
      let count;
      while ((count = await checkFiles(expected)) < expected) {
        assert(Date.now() < deadline, 'Only ' + count + ' persisted receipts of ' + expected);
        await sleep(100);
      }
    });
  const receipts = await checkFiles(136);
  assert(receipts >= 136);
  console.log(
    'PASS DSH',
    (await run('--version')).stdout.trim(),
    process.version,
    'vault, locks, wrong password, redacted receipts:',
    receipts,
  );
  for (const [verb, times] of Object.entries(timings)) {
    times.sort((a, b) => a - b);
    console.log(
      verb,
      times.length,
      'Web RPC p50/p95 ms',
      times[29].toFixed(3),
      times[56].toFixed(3),
    );
  }
} finally {
  await rm(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
