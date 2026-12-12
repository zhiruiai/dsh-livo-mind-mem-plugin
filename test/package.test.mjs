import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import test from 'node:test';
import { gatewayBaseUrl } from '../scripts/gateway-config.cjs';
import { apply as applyPlugin } from 'dsh-mind-mem-plugin';
import { MemoryEngine } from 'dsh-mind-mem-plugin/engine';
import { apply as applyRouter } from 'dsh-mind-mem-plugin/headless-router';
import manifest from 'dsh-mind-mem-plugin/package.json' with { type: 'json' };
import { storageCommand as legacyStorage } from '../storage.mjs';
import { storageCommand } from '../lib/memory/storage.js';

test('public module, command and Cordis patch paths resolve after compilation', async () => {
  assert.equal(typeof applyPlugin, 'function');
  assert.equal(typeof applyRouter, 'function');
  const engine = new MemoryEngine(':memory:');
  engine.close();
  await access(new URL('../' + manifest.bin['mindmem-storage'], import.meta.url));
  for (const key of Object.keys(manifest.exports).filter(key => key.endsWith('.yml'))) {
    await access(new URL(import.meta.resolve(manifest.name + key.slice(1))));
  }
});

test('legacy storage imports expose the compiled command without running the CLI', () => {
  assert.equal(legacyStorage, storageCommand);
});

test('gateway smoke runs accept caller-selected endpoints and reject credentials in URLs', () => {
  assert.equal(gatewayBaseUrl('https://example.invalid/v1/'), 'https://example.invalid/v1');
  assert.equal(gatewayBaseUrl('http://[::1]:8080/v1'), 'http://[::1]:8080/v1');
  for (const invalid of [
    '',
    'http://example.invalid/v1',
    'https://demo@example.invalid/v1',
    'https://example.invalid/v1?session=fixture',
    'https://example.invalid/v1#fixture',
  ]) {
    assert.throws(() => gatewayBaseUrl(invalid), (error) =>
      error.message.includes('SODU_BASE_URL') && (!invalid || !error.message.includes(invalid)),
    );
  }
});
