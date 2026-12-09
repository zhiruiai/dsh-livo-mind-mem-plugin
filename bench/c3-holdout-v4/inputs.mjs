import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

export const sha = b => createHash('sha256').update(b).digest('hex');
const base = new URL('./',import.meta.url);
export const here = name => new URL(name,base);
const bytes = readFileSync(here('blind.json'));
assert.equal(sha(bytes),'23baf579fc92275f0e35599e56695cfe979f8d032b881a61fa110e410b13655c');
export const sample = JSON.parse(bytes);
assert.equal(sample.length,160);
