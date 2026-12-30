// Exercise the actual Web profile through the same authenticated RPCs as its UI.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { findDsh } from './dsh-cli.mjs';
import { startVault } from './vault.mjs';

const run = promisify(execFile);

export async function withWeb({ cli, cwd, env, patch, password }, test) {
  const args = [cli, 'web'];
  if (patch) args.push('--patch', patch);
  args.push('--host', '127.0.0.1', '--port', '0', '--no-open');
  const host = password ? startVault({ cli, patch, cwd, env, capture: true }, password) : spawn(process.execPath, args, {
    cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const closed = new Promise((done) => host.once('close', done));
  try {
    return await test(await connect(host, cwd));
  } finally {
    if (host.exitCode === null && host.pid) {
      if (process.platform === 'win32') {
        await run('taskkill', ['/PID', String(host.pid), '/T', '/F'], { windowsHide: true });
      } else {
        host.kill('SIGTERM');
      }
    }
    await closed;
  }
}

async function connect(host, cwd) {
  let output = '';
  const collect = (chunk) => { output = (output + chunk.toString()).slice(-16_384); };
  host.stdout.on('data', collect);
  host.stderr.on('data', collect);
  // Complete lines only: a pipe read can split the single-use bootstrap URL.
  let url;
  const deadline = Date.now() + 90_000;
  while (!url) {
    assert(host.exitCode === null && Date.now() < deadline, 'DSH Web failed to announce its URL');
    const match = output.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[^\s]+(?=\s)/u);
    if (match) url = new URL(match[0]);
    else await sleep(100);
  }
  const login = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000) });
  assert(login.status >= 300 && login.status < 400, 'Expected local login redirect');
  const cookie = login.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
  assert(cookie.length > 0, 'Expected browser session cookie');
  const page = await fetch(url.origin, { headers: { cookie }, signal: AbortSignal.timeout(10_000) });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<html\b/iu);

  async function rpc(method, args, expectError = false) {
    const rpcId = randomUUID();
    const reply = await fetch(new URL('/api/' + method, url.origin), {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: url.origin, cookie },
      body: JSON.stringify({ type: 'client-request', rpcId, method, payload: { args } }),
      signal: AbortSignal.timeout(20_000),
    });
    assert.equal(reply.status, 200, method);
    const body = await reply.json();
    assert.equal(body.rpcId, rpcId, method);
    if (expectError) {
      assert.equal(body.result.ok, false, method + ' was not blocked');
      return body.result.error;
    }
    assert.equal(body.result.ok, true, method + ': ' + (body.result.error?.code ?? 'failed'));
    return body.result.value;
  }
  const create = async () => (await rpc('session/create', { request: { cwd } })).sessionId;
  const command = async (agentId, input) => {
    const value = await rpc('commands/execute', { agentId, line: '/mindmem ' + input, submittedAttachments: [] });
    assert.equal(value.result.kind, 'success');
    return value.result.text;
  };
  return { rpc, create, command };
}

async function smoke({ rpc, create, command }) {
  const first = await create();
  assert((await rpc('commands/list', { agentId: first })).some((entry) => entry.name === 'mindmem'));
  assert.match(await command(first, 'set ticket = violet'), /Saved/);
  assert.equal(await command(first, 'get ticket'), 'violet');
  const second = await create();
  assert.notEqual(first, second);
  assert.match(await command(second, 'get ticket'), /No memory/);
  assert.match(await command(first, 'forget ticket'), /Erased 1/);
  assert.match(await command(first, 'get ticket'), /No memory/);
}

if (import.meta.main ?? (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))) {
  const archive = process.argv[2] ?? process.env.DSH_SMOKE_PACKAGE;
  assert(archive, 'Usage: node scripts/web-smoke.mjs <plugin.tgz>');
  const cli = await findDsh();
  const root = await mkdtemp(join(tmpdir(), 'mindmem-web-'));
  const cwd = join(root, 'workspace');
  const env = {
    ...process.env, DSH_HOME: join(root, 'home'),
    DEEPSEEK_API_KEY: 'local-fixture-only', DEEPSEEK_BASE_URL: 'http://127.0.0.1:1',
  };
  const invoke = (...args) =>
    run(process.execPath, [cli, ...args], { cwd, env, windowsHide: true, timeout: 90_000 });
  try {
    await mkdir(cwd);
    const { stdout: version } = await invoke('--version');
    await invoke('plugin', '--profile', 'web', 'add', 'file:' + resolve(archive));
    const config = await invoke('web', '--dump-config');
    assert.match(config.stdout, /id: dsh-mind-mem-plugin/);
    await withWeb({ cli, cwd, env }, smoke);
    console.log('PASS DSH ' + version.trim() + ': Web UI, native commands, session isolation and erasure');
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
