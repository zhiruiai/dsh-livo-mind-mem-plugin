import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const sha = b => createHash('sha256').update(b).digest('hex');
export const round = process.env.C3_BENCH_ROUND ?? '4';
const hashes = JSON.parse(readFileSync(new URL('./protocol-hashes.json',import.meta.url)));
assert(Object.hasOwn(hashes,round));
const base = process.env.C3_BENCH_WORKSPACE
  ? pathToFileURL(resolve(process.env.C3_BENCH_WORKSPACE) + sep)
  : new URL('../c3-holdout-v'+round+'/',import.meta.url);
export const here = name => new URL(name,base);
const protocolBytes = readFileSync(here('protocol.json'));
assert.equal(sha(protocolBytes),hashes[round]);
export const protocol = JSON.parse(protocolBytes);
const bytes = readFileSync(here('blind.json'));
assert.equal(sha(bytes),protocol.inputs_sha256 ?? protocol.inputSHA256);
export const sample = JSON.parse(bytes);
assert.equal(sample.length,protocol.questions);
