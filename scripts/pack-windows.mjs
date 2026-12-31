// Build from the npm allowlist. Retain the Windows x64 bindings and third-party licenses.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { buildSync } from 'esbuild';

const work = mkdtempSync(join(tmpdir(), 'mindmem-pack-'));
const destination = resolve(process.env.MINDMEM_PACK_DIR || 'dist/encryption');
const output = join(destination, 'MindMem-encryption-win32-x64.tgz');
const tar = (...args) => execFileSync('tar', args, { cwd: work, windowsHide: true });
try {
  mkdirSync(destination, { recursive: true });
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
  // Fewer module lookups on cold boot. The router and plugin must share a
  // command scope. Keep engine chunks beside the lazy protected.js binding.
  buildSync({
    entryPoints: ['lib/harness/plugin.js', 'lib/memory/engine.js'],
    outbase: 'lib',
    outdir: join(work, 'package/lib'),
    platform: 'node',
    target: 'node24',
    format: 'esm',
    packages: 'external',
    external: ['./command-scope.js'],
    bundle: true,
    splitting: true,
    chunkNames: 'memory/boot-[hash]',
  });
  // One shared protected module owns the one-shot handoff in the Windows package.
  buildSync({
    entryPoints: ['lib/memory/protected.js'],
    outdir,
    define: { MINDMEM_WIN_UNLOCK: 'true' },
    platform: 'node',
    target: 'node24',
    format: 'esm',
    packages: 'external',
    bundle: true,
  });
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
  // Use npm's own tar reader for generated files and verify before publishing a checksum.
  const archivePath = join(work, 'candidate.tgz');
  createRequire(process.env.npm_execpath)('tar').create(
    { cwd: work, file: archivePath, portable: true, gzip: true, sync: true },
    ['package'],
  );
  mkdirSync(join(work, 'verify'));
  tar('-xzf', archivePath, '-C', 'verify');
  for (const file of readdirSync(join(work, 'package'), { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const path = join(file.parentPath, file.name);
    const unpacked = join(work, 'verify', relative(work, path));
    if (!readFileSync(path).equals(readFileSync(unpacked)))
      throw Error('Archive mismatch: ' + file.name);
  }
  copyFileSync(archivePath, output);
  const sha256 = createHash('sha256').update(readFileSync(output)).digest('hex');
  writeFileSync(output + '.sha256', sha256 + '  MindMem-encryption-win32-x64.tgz\n');
  console.log(sha256);
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 3 });
}
