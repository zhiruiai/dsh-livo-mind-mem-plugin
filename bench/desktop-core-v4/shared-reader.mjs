// The v3 reader loads its protocol beside its own module. Pair that unchanged
// reader with the v4 locks in isolation, leaving both source trees untouched.
import assert from 'node:assert/strict';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [mode, directory = import.meta.dirname] = process.argv.slice(2);
assert.ok(['--run', '--verify'].includes(mode), 'shared-reader.mjs --run|--verify [run-directory]');
const scratch = await mkdtemp(join(tmpdir(), 'dsh-v4-reader-'));
try {
  const reader = join(scratch, 'shared-reader.mjs');
  await copyFile(new URL('../desktop-core-v3/shared-reader.mjs', import.meta.url), reader);
  for (const file of ['candidate-lock', 'budget-protocol', 'protocol', 'cases', 'gold']) {
    const name = file + '.json';
    await copyFile(new URL(name, import.meta.url), join(scratch, name));
  }
  process.argv[3] = directory;
  await import(pathToFileURL(reader).href);
} finally {
  await rm(scratch, { recursive: true, force: true });
}
