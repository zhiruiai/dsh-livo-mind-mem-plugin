import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { chmod, link, readFile, rename, stat, symlink, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createKeys, unlockKeys } from '../lib/memory/keys.js';
import { storageCommand as run } from '../lib/memory/storage.js';
import { testDeviceKeys, testEncryptedStore } from './device.mjs';

if (process.platform === 'linux') {
  testDeviceKeys(
    'credentials must be private regular files, never links or partial keys',
    async () => {
      const dir = process.env.CREDENTIALS_DIRECTORY;
      const file = join(dir, 'mindmem.key');
      const create = () => createKeys('local', 'ab'.repeat(16));
      const refused = () => assert.rejects(create(), /^Error: Cannot protect memory key/);
      const { envelope } = await create();
      await chmod(dir, 0o755);
      await refused();
      await chmod(dir, 0o700);
      await chmod(file, 0o640);
      await refused();
      await chmod(file, 0o400);
      await rename(file, file + '.old');
      await refused();
      await symlink(file + '.old', file);
      await refused();
      await unlink(file);
      await link(file + '.old', file);
      await refused();
      for (const size of [0, 31, 33, 64, 32]) {
        await unlink(file);
        await writeFile(file, randomBytes(size), { flag: 'wx', mode: 0o400 });
        if (size !== 32) await refused();
      }
      await assert.rejects(unlockKeys(envelope, 'local'), /^Error: Cannot unlock memory key/);
      await create();
      for (const invalid of ['', '.']) {
        process.env.CREDENTIALS_DIRECTORY = invalid;
        await refused();
      }
    },
  );

  testEncryptedStore(
    'a pq backup can move to a new Linux device without the old credential',
    async () => {
      const path = (name) => join(process.env.CREDENTIALS_DIRECTORY, name);
      const key = path('mindmem.key'),
        offline = path('offline');
      const live = path('live'),
        backup = path('backup'),
        stamp = path('stamp');
      await run(['keygen', offline]);
      const { storeId } = await run(['init', live, 'pq', offline]);
      const { sha256 } = await run(['backup', live, backup]);
      await run(['checkpoint', live, stamp]);
      const sealed = await readFile(live + '.sealed');
      await unlink(key);
      await assert.rejects(run(['init', path('missing'), 'local']));
      for (const name of ['missing', 'missing.sealed'])
        await assert.rejects(stat(path(name)), { code: 'ENOENT' });
      await writeFile(key, randomBytes(32), { flag: 'wx', mode: 0o400 });
      await assert.rejects(run(['check', live]), /^Error: Cannot unlock memory key/);
      assert.deepEqual(await readFile(live + '.sealed'), sealed);
      await run(['restore', backup, stamp, sha256, path('new'), offline]);
      await unlink(offline);
      assert.equal((await run(['check', path('new')])).storeId, storeId);
    },
  );
}
