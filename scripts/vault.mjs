// Read both inputs before starting DSH. No secret in argv, YAML or shell history.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readPassword, readPrivateLine } from '../lib/memory/passphrase.js';
import { findDsh } from './dsh-cli.mjs';

// Only optimise a literal absolute path. Other patches use the normal DSH path.
function startupArgs(env, patch, profile) {
  const home = env.DSH_HOME || join(homedir(), '.dsh');
  const entry = join(
    home,
    'profiles',
    profile,
    'node_modules/dsh-mind-mem-plugin/lib/memory/preload.js',
  );
  if (!isAbsolute(entry) || !existsSync(entry)) return [];
  const source = readFileSync(patch, 'utf8');
  let path;
  try {
    path = JSON.parse(source).find((p) => p.id === 'dsh-mind-mem-plugin')?.config?.vaultPath;
  } catch {
    const sections = source
      .split(/^(?=- )/m)
      .filter((s) => /^- id: dsh-mind-mem-plugin\s*\r?\n  config:\s*\r?\n/.test(s));
    if (sections.length !== 1) return [];
    const match = [...sections[0].matchAll(/^    vaultPath: +([^#\r\n]+)$/gm)];
    if (match.length === 1) path = match[0][1].trim();
  }
  if (typeof path !== 'string' || !isAbsolute(path) || !existsSync(path)) return [];
  env.MINDMEM_START_VAULT = path;
  return ['--import', pathToFileURL(entry).href];
}

export function startVault(
  { cli, patch, cwd, env, capture, imports = [], desktop = false, node = process.execPath },
  password,
  task,
) {
  const started = performance.now();
  const admin = fileURLToPath(new URL('../headless-admin.patch.yml', import.meta.url));
  const headless = desktop || task;
  const args = headless
    ? ['headless', '--patch', admin, '--patch', patch, '-']
    : ['web', '--patch', patch, '--host', '127.0.0.1', '--port', '0', '--no-open'];
  const output = capture ? 'pipe' : 'inherit';
  const locked = env.MINDMEM_DUAL === '1' && !password?.length;
  const launchEnv = { ...env };
  delete launchEnv.MINDMEM_START_VAULT;
  delete launchEnv.MINDMEM_DESKTOP;
  if (desktop) launchEnv.MINDMEM_DESKTOP = '1';
  if (locked) delete launchEnv.MINDMEM_UNLOCK_FD;
  else launchEnv.MINDMEM_UNLOCK_FD = '3';
  const early = locked ? [] : startupArgs(launchEnv, patch, args[0]);
  const setupMs = performance.now() - started;
  const child = spawn(node, [...imports, ...early, cli, ...args], {
    cwd,
    env: launchEnv,
    windowsHide: true,
    stdio: [headless ? 'pipe' : 'ignore', output, output, locked ? 'ignore' : 'pipe'],
    timeout: capture && task ? 60000 : 0,
  });
  // The host may reject the profile and close either pipe during startup.
  function send(pipe, value) {
    const bytes = Buffer.from(value);
    pipe.on('error', () => {});
    // On Windows a graceful pipe shutdown can leave the reader waiting for
    // EOF after the write completes. Only the dedicated, one-shot fd uses this.
    if (process.platform === 'win32' && pipe === child.stdio[3]) {
      pipe.write(bytes, () => {
        bytes.fill(0);
        pipe.destroy();
      });
    } else pipe.end(bytes, () => bytes.fill(0));
  }
  const beforePipe = performance.now();
  if (!locked) send(child.stdio[3], password);
  const pipeMs = performance.now() - beforePipe;
  if (task) send(child.stdin, task);
  return Object.assign(child, { setupMs: setupMs + pipeMs });
}

if (
  import.meta.main ??
  (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
) {
  const [patch, mode = 'headless', ...extra] = process.argv.slice(2);
  if (!patch || extra.length || !['headless', 'web', 'chat'].includes(mode))
    throw Error('Usage: node scripts/vault.mjs VAULT_PATCH [headless|web|chat]');
  const cli = await findDsh();
  const password =
    mode === 'chat'
      ? await readPrivateLine('MindMem passphrase (blank keeps vault locked)')
      : await readPassword('unlock', false);
  let command, task, child;
  try {
    if (mode === 'headless') {
      command = await readPrivateLine('/mindmem (get, set or forget, input hidden)');
      task = Buffer.concat([Buffer.from('/mindmem '), command]);
    }
    const env = { ...process.env };
    if (mode === 'chat') {
      env.MINDMEM_DUAL = '1';
      task = await readPrivateLine('MindMem chat (input hidden)');
    }
    child = startVault({ cli, patch: resolve(patch), env }, password, task);
  } finally {
    password.fill(0);
    command?.fill(0);
    task?.fill(0);
  }
  process.exitCode = await new Promise((done) => child.once('close', (code) => done(code ?? 1)));
}
