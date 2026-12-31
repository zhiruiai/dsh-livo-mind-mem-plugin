import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryEngine } from '../lib/memory/engine.js';
import { storageCommand } from '../lib/memory/storage.js';
import { testEncryptedStore } from './device.mjs';
import test from 'node:test';
import { readPassword, unwrapSecret, wrapSecret } from '../lib/memory/passphrase.js';
import { startVault } from '../scripts/vault.mjs';

const options = { encryption: { mode: 'vault' } };
const secret = () => Buffer.from(randomBytes(24).toString('hex'));
const scope = { role: 'owner', subject: 'u', speaker: 'u', audience: ['u'] };

test('launcher delivers a complete one-shot password separately from the task', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'mindmem-pipe-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const cli = join(cwd, 'reader.mjs');
  const module = new URL('../lib/memory/passphrase.js', import.meta.url);
  await writeFile(
    cli,
    `
    import assert from 'node:assert/strict';
    import { readPassword } from '${module.href}';
    const bytes = await readPassword('unlock', false);
    assert.ok(bytes.equals(Buffer.alloc(Number(process.env.TEST_SIZE), 97)));
    assert.equal(process.env.MINDMEM_UNLOCK_FD, undefined);
    let task = '';
    for await (const chunk of process.stdin) task += chunk;
    assert.equal(task, 'read');
  `,
  );
  for (const size of [12, 1024]) {
    const env = { ...process.env, DSH_HOME: cwd, TEST_SIZE: String(size) };
    const child = startVault(
      { cli, patch: cli, cwd, env, capture: true },
      Buffer.alloc(size, 97),
      'read',
    );
    const errors = [];
    child.stderr.on('data', (chunk) => errors.push(chunk));
    assert.equal((await once(child, 'close'))[0], 0, Buffer.concat(errors).toString());
  }
});

test('vault rejects untrusted input channels and damaged or mislabelled secrets', async () => {
  await assert.rejects(MemoryEngine.open(':memory:', {}, secret()), /requires vault/);
  await assert.rejects(storageCommand(['keygen', '--protected']), /Usage/);
  const before = process.env.MINDMEM_UNLOCK_FD;
  try {
    for (const value of ['0', '1', '2', '-1', 'file', '']) {
      process.env.MINDMEM_UNLOCK_FD = value;
      await assert.rejects(readPassword('unlock', false), /descriptor/);
      assert.equal(process.env.MINDMEM_UNLOCK_FD, undefined);
    }
  } finally {
    if (before !== undefined) process.env.MINDMEM_UNLOCK_FD = before;
  }
  const pw = secret();
  const sealed = await wrapSecret(secret(), pw, 'recovery');
  await assert.rejects(unwrapSecret(sealed, pw, 'device'));
  sealed[sealed.length - 1] ^= 1;
  await assert.rejects(unwrapSecret(sealed, pw, 'recovery'));
});

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'mindmem-vault-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  const file = (name) => join(dir, name);
  const credentials = { unlock: secret(), recovery: secret() };
  credentials.new = credentials.unlock;
  async function run(args, changes) {
    const inputs = [];
    try {
      return await storageCommand(args, async (use) => {
        const copy = Buffer.from(changes?.[use] ?? credentials[use]);
        inputs.push(copy);
        return copy;
      });
    } finally {
      assert.ok(inputs.every((b) => b.every((v) => v === 0)));
    }
  }
  await run(['keygen', file('offline'), '--protected']);
  return { run, file, credentials };
}

testEncryptedStore('early vault unlock is single use, expires and rejects changes', async (t) => {
  const { run, file, credentials } = await fixture(t);
  const path = file('early');
  await run(['init', path, 'vault', file('offline')]);
  const code = `
    import assert from 'node:assert/strict';
    import { mock } from 'node:test';
    import { readFileSync, writeFileSync } from 'node:fs';
    import { openProtected, prepareVault } from './lib/memory/protected.js';
    const [path, mode, worker] = process.argv.slice(1);
    const take = () => openProtected(path, 'vault');
    if (mode === 'expire') mock.timers.enable({ apis:['setTimeout'] });
    const ready = prepareVault(path, !!worker);
    if (mode === 'wrong') {
      await assert.rejects(ready, /Cannot unlock/);
      await assert.rejects(take(), /Cannot unlock/);
    } else if (mode === 'changed') {
      const original = readFileSync(path+'.sealed');
      if (worker) await ready;
      const promised = take();
      writeFileSync(path+'.sealed', '{}');
      await ready;
      await assert.rejects(promised, /changed/);
      writeFileSync(path+'.sealed', original);
    } else {
      await ready;
      if (mode === 'expire') {
        mock.timers.tick(30001);
        await assert.rejects(take(), /expired/);
      } else (await take()).db.close();
    }
    await assert.rejects(take(), /private unlock pipe/);
  `;
  for (const worker of process.platform === 'win32' ? ['', 'worker'] : ['']) {
    for (const mode of ['success', 'wrong', 'expire', 'changed']) {
      const child = spawn(
        process.execPath,
        ['--input-type=module', '-e', code, path, mode, worker],
        {
          env: { ...process.env, MINDMEM_UNLOCK_FD: '3' },
          stdio: ['ignore', 'ignore', 'pipe', 'pipe'],
          windowsHide: true,
          timeout: 20000,
        },
      );
      const err = [];
      child.stderr.on('data', (b) => err.push(b));
      child.stdio[3].on('error', () => {}).end(mode === 'wrong' ? secret() : credentials.unlock);
      assert.equal(
        (await once(child, 'close'))[0],
        0,
        worker + mode + ': ' + Buffer.concat(err).toString(),
      );
    }
  }
});

testEncryptedStore(
  'vault requires both credentials, protects recovery and refuses downgrade',
  async (t) => {
    const { run, file, credentials } = await fixture(t);
    const db = file('live'),
      key = file('offline');
    const init = ['init', db, 'vault', key];
    await run(['keygen', file('legacy')]);
    await assert.rejects(run(['init', db, 'vault', file('legacy')]), /protected recovery/);
    await assert.rejects(run(init, { recovery: secret() }));
    await assert.rejects(run(init, { new: credentials.recovery }), /different/);
    await assert.rejects(run(init, { new: Buffer.from('short') }));
    for (const path of [db, db + '.sealed']) await assert.rejects(stat(path), { code: 'ENOENT' });
    await run(init);
    await assert.rejects(run(['check', db], { unlock: secret() }), /Cannot unlock/);
    await assert.rejects(MemoryEngine.open(db, options), /private unlock pipe/);
    await assert.rejects(MemoryEngine.open(db, { encryption: { mode: 'pq' } }));
    assert.throws(() => new MemoryEngine(db));
    const original = await readFile(db + '.sealed', 'utf8');
    await writeFile(db + '.sealed', original.replace('"vault"', '"pq"'));
    await assert.rejects(MemoryEngine.open(db, { encryption: { mode: 'pq' } }));
    await writeFile(db + '.sealed', original);
    assert.equal((await run(['check', db])).mode, 'vault');
    for (const path of [db, db + '.sealed', key]) {
      const bytes = await readFile(path);
      for (const x of ['AGE-SECRET-KEY-', credentials.unlock, credentials.recovery])
        assert.ok(!bytes.includes(x));
    }
  },
);

testEncryptedStore(
  'vault migrates existing memory, rotates passwords and restores offline',
  async (t) => {
    const { run, file, credentials } = await fixture(t);
    const db = file('live'),
      key = file('offline');
    const plain = new MemoryEngine(file('old'));
    const value = '青瓷绿独立验收样品';
    try {
      const saved = plain.write({
        ...scope,
        id: 'test',
        at: 1,
        text: '我的颜色是' + value + '。',
        facts: [{ key: '颜色', value }],
      });
      assert.equal(saved.stored, 1);
    } finally {
      plain.close();
    }
    await run(['migrate', file('old'), db, 'vault', key]);
    const { sha256 } = await run(['backup', db, file('backup')]);
    await run(['checkpoint', db, file('stamp')]);
    const next = secret();
    await run(['migrate', db, file('rotated'), 'vault', key], { new: next });
    await assert.rejects(run(['check', file('rotated')]));
    const restore = ['restore', file('backup'), file('stamp'), sha256, file('copy'), key];
    await assert.rejects(run(restore, { recovery: secret() }));
    async function verify(path) {
      const engine = await MemoryEngine.open(path, options, next);
      try {
        assert.equal(
          engine.recall({ ...scope, at: 2, text: 'get 颜色', selection: { keys: ['颜色'] } }).value,
          value,
        );
      } finally {
        engine.close();
      }
      assert.ok(!(await readFile(path)).includes(value));
    }
    await verify(file('rotated'));
    // The Linux fixture restores the original environment after this test.
    if (process.platform === 'linux') {
      await writeFile(file('mindmem.key'), randomBytes(32), { mode: 0o400 });
      process.env.CREDENTIALS_DIRECTORY = file('');
      await assert.rejects(run(['check', db]), /Cannot unlock/);
    }
    await run(restore, { new: next });
    await rm(key);
    await verify(file('copy'));
  },
);
