import { randomBytes } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const linux = process.platform === 'linux';

function deviceTest(enabled) {
  return (name, run) =>
    test(name, { skip: !enabled }, async (t) => {
      if (linux) {
        const dir = await mkdtemp(join(tmpdir(), 'mindmem-device-'));
        const previous = process.env.CREDENTIALS_DIRECTORY;
        t.after(async () => {
          if (previous === undefined) delete process.env.CREDENTIALS_DIRECTORY;
          else process.env.CREDENTIALS_DIRECTORY = previous;
          await rm(dir, { recursive: true, force: true });
        });
        await writeFile(join(dir, 'mindmem.key'), randomBytes(32), { flag: 'wx', mode: 0o400 });
        process.env.CREDENTIALS_DIRECTORY = dir;
      }
      await run(t);
    });
}

const windows = process.platform === 'win32';
export const testDeviceKeys = deviceTest(windows || linux);
// The SQLite package ships Linux binaries for x64 and arm64.
export const testEncryptedStore = deviceTest(
  windows || (linux && ['x64', 'arm64'].includes(process.arch)),
);
