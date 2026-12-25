// Build from the npm allowlist. Retain the Windows x64 bindings and third-party licenses.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';

const work = mkdtempSync(join(tmpdir(), 'mindmem-pack-'));
const output = resolve('dist/encryption/MindMem-encryption-win32-x64.tgz');
const tar = (...args) => execFileSync('tar', args, { cwd: work, windowsHide: true });
try {
  mkdirSync(resolve('dist/encryption'), { recursive: true });
  const archive = execFileSync(
    process.execPath,
    [process.env.npm_execpath, 'pack', '--ignore-scripts', '--silent', '--pack-destination', work],
    { encoding: 'utf8', windowsHide: true },
  ).trim();
  const modules = 'package/node_modules/';
  const sqlite = modules + 'better-sqlite3-multiple-ciphers/';
  tar(
    '-xzf',
    archive,
    '--exclude',
    '*.node',
    '--exclude',
    sqlite + 'deps',
    '--exclude',
    sqlite + 'src',
  );
  tar(
    '-xzf',
    archive,
    sqlite + 'prebuilds/win32-x64.node',
    modules + '@primno/dpapi/prebuilds/win32-x64/@primno+dpapi.node',
  );
  // Load the wrapper in one file. The SQLite driver stays a native binding.
  const driver = join(work, sqlite, 'lib');
  buildSync({
    absWorkingDir: driver,
    entryPoints: ['win32-x64.js'],
    outfile: 'index.js',
    platform: 'node',
    bundle: true,
    external: ['*.node'],
  });
  // Compile outside the workspace and keep build paths out of the native module.
  const outdir = join(work, 'package/lib/memory');
  const target = 'x86_64-pc-windows-msvc';
  const source = join(work, 'age');
  const artifacts = resolve(process.env.CARGO_TARGET_DIR || 'dist/age-target');
  cpSync('native/age', source, { recursive: true, filter: (p) => !p.endsWith('target') });
  const flags = [
    '-Ctarget-feature=+crt-static',
    ...[homedir(), process.env.CARGO_HOME, tmpdir(), artifacts]
      .filter(Boolean)
      .map((p) => '--remap-path-prefix=' + p + '=build'),
  ];
  execFileSync(
    'cargo',
    [
      'build',
      '--manifest-path',
      join(source, 'Cargo.toml'),
      '--locked',
      '--release',
      '--target',
      target,
      '--target-dir',
      artifacts,
    ],
    {
      stdio: 'inherit',
      windowsHide: true,
      env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join('\x1f') },
    },
  );
  copyFileSync(join(artifacts, target, 'release/mindmem_age.dll'), join(outdir, 'device.node'));
  copyFileSync(join(source, 'THIRD-PARTY.txt'), join(outdir, 'device.LICENSE'));
  // Keep the JavaScript recovery implementation lazy.
  buildSync({
    entryPoints: ['lib/memory/keys.js'],
    outdir,
    define: { MINDMEM_WIN_UNLOCK: 'true' },
    platform: 'node',
    target: 'node24',
    format: 'esm',
    external: ['@primno/dpapi'],
    bundle: true,
    splitting: true,
    chunkNames: 'crypto-[hash]',
  });
  tar('-czf', output, 'package');
  const sha256 = createHash('sha256').update(readFileSync(output)).digest('hex');
  writeFileSync(output + '.sha256', sha256 + '  MindMem-encryption-win32-x64.tgz\n');
  console.log(sha256);
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 3 });
}
