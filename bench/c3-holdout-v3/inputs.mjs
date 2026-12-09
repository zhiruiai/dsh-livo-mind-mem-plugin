import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

export const sha = b => createHash('sha256').update(b).digest('hex');
const base = new URL('./',import.meta.url);
export const here = name => new URL(name,base);
const bytes = readFileSync(here('blind.json'));
assert.equal(sha(bytes),'469adf4fba65d2e43b263c17ed766bfe9f7ac01d41e1dc2e3fdfdcaaf12f80fc');
export const sample = JSON.parse(bytes);
assert.equal(sample.length,128);
