import assert from 'node:assert/strict';
import test from 'node:test';
import { createKeys, createRecovery, recoveryRecipient, unlockKeys } from '../lib/memory/keys.js';
import { testDeviceKeys } from './device.mjs';

const store = '0123abcd'.repeat(4);
function tamper(envelope) {
  const record = JSON.parse(envelope);
  const body = Buffer.from(record.body, 'base64');
  body[Math.floor(body.length / 2)] ^= 1;
  return JSON.stringify({ ...record, body: body.toString('base64') });
}

testDeviceKeys(
  'local keys bind mode, purpose and store, and reject damaged device records',
  async () => {
    const { envelope, key } = await createKeys('local', store);
    const opened = await unlockKeys(envelope, 'local');
    assert.ok(opened.key.equals(key) && opened.storeId === store);
    assert.ok(!(await createKeys('local', store)).key.equals(key));
    assert.ok(!envelope.includes(store) && !envelope.includes(key.toString('base64')));
    await assert.rejects(unlockKeys(envelope, 'pq'));
    await assert.rejects(unlockKeys(envelope, 'local', 'backup'));
    await assert.rejects(unlockKeys(tamper(envelope), 'local'));
  },
);

testDeviceKeys(
  'a live hybrid envelope opens with either the bound device or the offline identity',
  async () => {
    const { identity, recipient } = await createRecovery();
    const { envelope, key } = await createKeys('pq', store, recipient);
    const device = await unlockKeys(envelope, 'pq');
    const offline = await unlockKeys(envelope, 'pq', 'live', identity);
    assert.ok(device.key.equals(key) && offline.key.equals(key));
    assert.ok(device.recoveryRecipient === recipient && device.storeId === store);
    assert.ok(!envelope.includes(identity) && !envelope.includes(recipient));
    const other = await createKeys('pq', store, recipient);
    const swapped = { ...JSON.parse(envelope), device: JSON.parse(other.envelope).device };
    await assert.rejects(unlockKeys(JSON.stringify(swapped), 'pq'));
    await assert.rejects(unlockKeys(tamper(envelope), 'pq'));
    await assert.rejects(unlockKeys(envelope.replace('"pq"', '"local"'), 'local'));
  },
);

test(
  'device unlock authenticates the whole payload even with a matching DPAPI binding',
  { skip: process.platform !== 'win32' },
  async () => {
    const { Dpapi } = await import('@primno/dpapi');
    const { recipient } = await createRecovery();
    const { envelope, key } = await createKeys('pq', store, recipient);
    const record = JSON.parse(envelope);
    const body = Buffer.from(record.body, 'base64');
    const secret = Dpapi.unprotectData(Buffer.from(record.device, 'base64'), body, 'CurrentUser');
    try {
      body[body.length - 1] ^= 1;
      record.body = body.toString('base64');
      record.device = Buffer.from(Dpapi.protectData(secret, body, 'CurrentUser')).toString(
        'base64',
      );
      await assert.rejects(
        unlockKeys(JSON.stringify(record), 'pq'),
        /^Error: Cannot unlock memory key/,
      );
      assert.ok((await unlockKeys(envelope, 'pq')).key.equals(key));
    } finally {
      secret.fill(0);
      key.fill(0);
    }
  },
);

test('portable material is recovery-only and checkpoint digests cannot become database keys', async () => {
  const { identity, recipient } = await createRecovery();
  assert.ok(recipient.startsWith('age1pq1') && recipient === (await recoveryRecipient(identity)));
  const { envelope, key } = await createKeys('pq', store, recipient, 'backup');
  assert.equal(JSON.parse(envelope).device, undefined);
  assert.ok((await unlockKeys(envelope, 'pq', 'backup', identity)).key.equals(key));
  await assert.rejects(unlockKeys(envelope, 'pq', 'backup'));
  await assert.rejects(unlockKeys(envelope, 'pq', 'backup', (await createRecovery()).identity));
  await assert.rejects(unlockKeys(tamper(envelope), 'pq', 'backup', identity));
  const digest = 'cd'.repeat(32);
  const stamp = await createKeys('pq', store, recipient, 'checkpoint', digest);
  assert.ok(!stamp.envelope.includes(digest));
  const opened = await unlockKeys(stamp.envelope, 'pq', 'checkpoint', identity);
  assert.equal(opened.key.toString('hex'), digest);
  await assert.rejects(unlockKeys(stamp.envelope, 'pq', 'backup', identity));
  await assert.rejects(createKeys('pq', store, recipient, 'backup', digest));
  await assert.rejects(createKeys('pq', store, recipient, 'checkpoint'));
});

test('legacy and malformed recipients fail without exposing supplied values', async () => {
  const age = await import('age-encryption');
  const old = await age.generateX25519Identity();
  await assert.rejects(recoveryRecipient(old), {
    message: 'Invalid post-quantum recovery identity',
  });
  const legacy = await age.identityToRecipient(old);
  for (const to of [undefined, legacy, 'age1pq1invalid']) {
    await assert.rejects(
      createKeys('pq', store, to, 'backup'),
      /^Error: Cannot protect memory key/,
    );
  }
});
