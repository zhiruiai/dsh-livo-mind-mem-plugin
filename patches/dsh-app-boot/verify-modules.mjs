// Exercise the actual release build, including its default Node ESM/CJS loaders.
import assert from 'node:assert/strict';
import fs, {
  mkdtempSync,
  mkdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
assert(
  process.env.DSH_CLI_JS,
  'Set DSH_CLI_JS to the absolute path of the test copy of lib/bin.js',
);
const url = (f) => pathToFileURL(f).href;
const load = (p) =>
  import(
    url(join(dirname(process.env.DSH_CLI_JS), '../node_modules/@deepseek-ai', p, 'lib/index.js'))
  );
const { Context } = await load('cordis');
const { PluginPackages, createRuntimeResolution, prepareProfileEntries } = await load('dsh-app-boot');
const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'dsh-hmr-check-')));
const ctx = new Context();
const file = (p, s) => {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, s);
};
const name = 'local-lib',
  manifest = join(root, 'installed/package.json');
const profileDir = join(root, 'profiles/test');
const base = {
  profilesDir: dirname(profileDir),
  profileDir,
  entries: [
    {
      name: 'test-meta',
      packageDir: dirname(manifest),
      declarer: join(root, 'owner.json'),
      scope: 'installation',
      version: '1',
    },
  ],
  localPackageNames: [name],
};
const target = (v) => join(root, 'work', String(v));
const resolution = (v) => ({
  ...base,
  linkedRoots: [{ name, realPath: realpathSync.native(target(v)) }],
});
const entry = join(root, 'outside/entry.mjs'),
  link = join(dirname(entry), 'node_modules', name);
const linkTo = (v) =>
  symlinkSync(target(v), link, process.platform === 'win32' ? 'junction' : 'dir');
const writePackage = (dir, n) => {
  file(
    join(dir, 'package.json'),
    JSON.stringify({
      name,
      version: '1.0.0',
      type: 'module',
      exports: { import: './index.js', require: './index.cjs' },
    }),
  );
  file(join(dir, 'feature.js'), 'export const marker=' + n);
  file(
    join(dir, 'index.js'),
    "import {URL} from 'node:url'; export {marker} from './feature.js'; export const search=new URL(import.meta.url).search",
  );
  file(join(dir, 'index.cjs'), 'exports.marker=' + n);
};
// A changed sibling must resolve its own dependencies through the new real parent on refresh.
async function checkInstallation() {
  const home = join(root, 'install'),
    installAnchor = join(home, 'package.json'),
    deps = join(home, 'node_modules'),
    sibling = join(deps, 'z-local');
  const put = (dir, name, dependencies = {}, version = '1.0.0') =>
    file(join(dir, 'package.json'), JSON.stringify({ name, version, dependencies }));
  put(home, 'root-test', { 'a-local': '*', 'b-local': '*', 'z-local': '*' });
  for (const n of ['a-local', 'b-local']) put(join(deps, n), n);
  put(sibling, 'z-local', { 'child-lib': '*' });
  put(join(sibling, 'node_modules/child-lib'), 'child-lib');
  let live = await createRuntimeResolution({ home, installAnchor });
  const version = () => live.entries.find((item) => item.name === 'child-lib')?.version;
  assert.equal(version(), '1.0.0');
  for (const v of [2, 3]) {
    const next = join(home, 'release-' + v);
    put(next, 'z-local', { 'child-lib': '*' });
    put(join(next, 'node_modules/child-lib'), 'child-lib', {}, v + '.0.0');
    if (v === 2) renameSync(sibling, join(home, 'original'));
    else unlinkSync(sibling);
    symlinkSync(next, sibling, process.platform === 'win32' ? 'junction' : 'dir');
    live = await live.computeLatestResolution();
    assert.equal(version(), v + '.0.0');
  }
}
try {
  await checkInstallation();
  file(manifest, JSON.stringify({ name: 'test-meta', version: '1' }));
  file(
    entry,
    "import { createRequire } from 'node:module';export const esm=()=>import('local-lib');export const cjs=()=>createRequire(import.meta.url).resolve('local-lib')",
  );
  mkdirSync(dirname(link), { recursive: true });
  for (const v of [1, 2]) writePackage(target(v), v);
  linkTo(1);
  for (const v of [3, 4]) {
    const dir = join(profileDir, String(v));
    file(join(dir, 'package.json'), JSON.stringify({ imports: { '#alias': name } }));
    file(
      join(dir, 'entry.mjs'),
      "import { createRequire } from 'node:module';export const get=s=>import(s), local=createRequire(import.meta.url)",
    );
    writePackage(join(dir, 'node_modules', name), v);
  }
  await ctx.plugin(PluginPackages, { resolution: resolution(1) });
  const service = ctx.pluginPackages,
    parent = url(join(profileDir, 'entry.mjs'));
  const read = (fresh = false) => service.packageOf('test-meta', parent, fresh);
  const cached = read(true);
  assert.equal(cached.version, '1');
  file(manifest, '{"name":"test-meta","version":"2"}');
  assert.equal(read(true).version, '2');
  assert.equal(read(), cached);
  // Only the host version is stable within one synchronous preflight.
  const runtime = join(dirname(process.env.DSH_CLI_JS), '../node_modules/@deepseek-ai/dsh-app-boot/package.json');
  const original = fs.readFileSync;
  let reads = 0;
  try {
    fs.readFileSync = (path, ...args) => {
      if (path === runtime) reads++;
      return original(path, ...args);
    };
    const host = { get: (key) => key === 'profileContext' ? { dir: profileDir } : ctx.get(key) };
    const rows = Array.from({ length: 100 }, (_, i) => ({ id: String(i), name: 'test-meta' }));
    for (const pass of [1, 2]) {
      const checked = prepareProfileEntries(host, rows, parent);
      assert.equal(checked.filter((row) => !row.disabled).length, rows.length);
      assert.equal(reads, pass);
    }
  } finally {
    fs.readFileSync = original;
  }
  file(manifest, '{');
  assert.throws(() => read(true), SyntaxError);
  unlinkSync(manifest);
  assert.throws(() => read(true), { code: 'ENOENT' });
  file(manifest, '{"name":"test-meta","version":"1"}');
  for (const v of [3, 4]) {
    const { get, local } = await import(url(join(profileDir, String(v), 'entry.mjs')));
    const first = await get(name);
    assert.equal(first.marker, v);
    assert.equal(await get(name), first);
    assert.equal(await get('#alias'), first);
    assert.equal(local('#alias').marker, v);
    assert.equal(local.resolve('#alias'), local.resolve(name));
    assert.throws(() => local('#missing'), { code: 'ERR_PACKAGE_IMPORT_NOT_DEFINED' });
    const rev = await get('./node_modules/local-lib/index.js?v=2');
    assert.notEqual(first, rev);
    assert.equal(rev.marker, v);
    assert.equal(rev.search, '?v=2');
  }
  const { esm, cjs } = await import(url(entry));
  const a = await esm();
  assert.equal(a.marker, 1);
  assert.equal(cjs(), join(realpathSync.native(target(1)), 'index.cjs'));
  unlinkSync(link);
  linkTo(2);
  service.replace(resolution(2));
  const b = await esm();
  assert.equal(b.marker, 2);
  assert.equal(a.marker, 1);
  assert.equal(cjs(), join(realpathSync.native(target(2)), 'index.cjs'));
  unlinkSync(link);
  linkTo(1);
  service.replace(resolution(1));
  assert.equal(await esm(), a);
  assert.equal(b.marker, 2);
  console.log(
    'PASS rc.4 release build: installation refresh, manifests, importer separation, URL query, ESM and CJS link switch and rollback.',
  );
} finally {
  await ctx.fiber.dispose();
  if (dirname(root) === realpathSync.native(tmpdir()) && realpathSync.native(root) === root)
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
}
