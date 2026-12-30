// Use only the installed, verified plugin. Test fresh files on the three actual filesystems.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const work = [];
let stage = 'arguments';
let result;
try {
  const [plugin, ...roots] = process.argv.slice(2);
  const mode = roots.length === 4 ? roots.pop() : 'off';
  assert(['off', 'local', 'pq', 'vault'].includes(mode));
  assert(plugin && roots.length === 3 && roots.every(Boolean));
  stage = 'plugin';
  const dir = await realpath(plugin);
  const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
  assert(pkg.name === 'dsh-mind-mem-plugin' && pkg.version === '1.1.0-rc.17');
  const load = (name) => import(pathToFileURL(join(dir, 'lib', 'memory', name + '.js')).href);
  const { MemoryEngine } = await load('engine');
  const { storageCommand: run } = await load('storage');
  const vault = mode === 'vault';
  const password = vault ? randomBytes(24).toString('hex') : undefined;
  const recovery = vault ? randomBytes(24).toString('hex') : undefined;
  const storageCommand = (args) => run(args, async use => Buffer.from(use === 'recovery' ? recovery : password));
  stage = 'directories';
  for (const root of roots) {
    const path = await realpath(root);
    assert((await stat(path)).isDirectory());
    work.push(await mkdtemp(join(path, '.mindmem-drill-')));
  }
  const source = join(work[0], 'memory.sqlite');
  const snapshot = join(work[1], 'snapshot.sqlite');
  const checkpoint = join(work[1], 'erasure.json');
  const restored = join(work[2], 'restored.sqlite');
  stage = 'write';
  const keys = mode === 'pq' || vault ? [join(work[2], 'offline.key')] : [];
  const open = (path) => MemoryEngine.open(path, { encryption: { mode } }, vault ? Buffer.from(password) : undefined);
  if (keys.length) await storageCommand(['keygen', ...keys, ...(vault ? ['--protected'] : [])]);
  if (mode !== 'off') await storageCommand(['init', source, mode, ...keys]);
  const db = await open(source);
  const scope = { role: 'drill', subject: 'probe', speaker: 'probe', audience: ['probe'] };
  const entry = {
    ...scope,
    text: 'My rehearsal color is green.',
    id: 'first',
    at: 1,
    facts: [{ key: 'color', value: 'green' }],
  };
  try {
    assert.equal(db.write(entry).stored, 1);
    assert.equal(db.forget({ ...scope, key: 'color', id: 'erase', at: 2 }).deleted, 1);
  } finally {
    db.close();
  }
  stage = 'backup';
  const receipt = await storageCommand(['backup', source, snapshot]);
  stage = 'checkpoint';
  await storageCommand(['checkpoint', source, checkpoint]);
  stage = 'restore';
  await storageCommand(['restore', snapshot, checkpoint, receipt.sha256, restored, ...keys]);
  stage = 'integrity';
  const check = await storageCommand(['check', restored]);
  assert(
    check.integrity === 'ok' &&
      check.storeId === receipt.storeId &&
      check.erasuresSha256 === receipt.erasuresSha256,
  );
  stage = 'lateWrite';
  const copy = await open(restored);
  try {
    assert.equal(copy.write({ ...entry, id: 'late' }).stored, 0);
  } finally {
    copy.close();
  }
  result = { ok: true, mode, version: pkg.version, restored: true, delayedWriteBlocked: true };
} catch (e) {
  result = { ok: false, stage, code: e.code ?? 'FAILED' };
} finally {
  for (const path of work) {
    try {
      await rm(path, { recursive: true, maxRetries: 3 });
    } catch {
      result = { ...result, ok: false, cleanupFailed: true };
    }
  }
}
console.log(JSON.stringify(result));
if (!result.ok) process.exitCode = 1;
