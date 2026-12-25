#!/usr/bin/env node
// Compatibility entry point for existing 0.11 backup and restore scripts.
import { realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { storageCommand, storageCli } from './lib/memory/storage.js';

export { storageCommand };

if (process.argv[1] && await realpath(process.argv[1]) === await realpath(fileURLToPath(import.meta.url))) {
  await storageCli();
}
