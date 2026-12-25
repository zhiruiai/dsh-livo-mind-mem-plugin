import { lstatSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import type { EngineOptions } from './types.js';

export const suffix = '.sealed';
export function envelopeFor(path: string) {
  const name = path + suffix;
  const stat = lstatSync(name, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isFile() || stat.size < 1 || stat.size > 65536) throw Error('Invalid key envelope');
  return readFileSync(name, 'utf8');
}

export function openPlain(path: string | Buffer | URL, policy?: EngineOptions['encryption']) {
  if (policy !== undefined && policy?.mode !== 'off')
    throw Error('Use MemoryEngine.open with a provisioned encrypted database');
  const file = path instanceof URL ? fileURLToPath(path) : String(path);
  if (file !== ':memory:' && envelopeFor(file) !== undefined)
    throw Error('Encrypted memory requires its configured protection mode');
  return new DatabaseSync(path);
}
