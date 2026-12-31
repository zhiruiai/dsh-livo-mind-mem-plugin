import * as crypto from 'node:crypto';
import { closeSync, constants, fstatSync, readSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { promisify } from 'node:util';

type Purpose = 'unlock' | 'new' | 'recovery';
/** Return a fresh, caller-owned buffer. Never put a secret in the DSH config. */
export type PasswordReader = (purpose: Purpose, confirm: boolean) => Promise<Buffer>;

export async function readPrivateLine(label: string) {
  if (!process.stdin.isTTY || !process.stderr.isTTY)
    throw Error('A private terminal or pipe is required');
  // No readline output stream: raw terminal input is never echoed.
  const rl = createInterface({ input: process.stdin, terminal: true, historySize: 0 });
  const cancel = new AbortController();
  rl.once('SIGINT', () => cancel.abort());
  rl.once('close', () => cancel.abort());
  try {
    process.stderr.write(label + ': ');
    return Buffer.from(await rl.question('', { signal: cancel.signal }));
  } finally {
    rl.close();
    process.stderr.write('\n');
  }
}

// A launcher may supply a single short value over a dedicated inherited pipe.
// fd 0 belongs to DSH tasks. Do not let a password be interpreted as a chat.
function fromPipe(value: string) {
  if (!/^\d{1,4}$/.test(value) || Number(value) < 3) throw Error('Invalid password descriptor');
  const fd = Number(value);
  const stat = fstatSync(fd);
  // Windows reports S_IFIFO for inherited pipes even when isFIFO() is false.
  if ((stat.mode & constants.S_IFMT) !== constants.S_IFIFO && !stat.isSocket())
    throw Error('Expected a password pipe');
  const bytes = Buffer.alloc(1027);
  try {
    let n = 0;
    while (n < bytes.length) {
      const count = readSync(fd, bytes, n, bytes.length - n, null);
      if (!count) break;
      n += count;
    }
    if (bytes[n - 1] === 10) {
      n--;
      if (bytes[n - 1] === 13) n--;
    }
    // Never transfer a slab shared with unrelated data to the unlock worker.
    const result = Buffer.alloc(n);
    bytes.copy(result, 0, 0, n);
    return result;
  } finally {
    bytes.fill(0);
    closeSync(fd);
  }
}

export function takePasswordPipe(purpose: Purpose) {
  const name = 'MINDMEM_' + purpose.toUpperCase() + '_FD';
  const fd = process.env[name];
  if (fd === undefined) return;
  delete process.env[name];
  return fromPipe(fd);
}

export const readPassword: PasswordReader = async (purpose, confirm) => {
  const piped = takePasswordPipe(purpose);
  if (piped) return piped;
  const first = await readPrivateLine('MindMem ' + purpose + ' passphrase');
  if (!confirm) return first;
  try {
    const again = await readPrivateLine('Confirm passphrase');
    try {
      if (!first.equals(again)) throw Error('Passphrases differ');
      return first;
    } finally {
      again.fill(0);
    }
  } catch (err) {
    first.fill(0);
    throw err;
  }
};

// Version 1 fixes the Argon2id parameters (RFC 9106, second recommendation).
// Untrusted files cannot select KDF costs. GCM authenticates the purpose.
async function derive(password: Buffer, nonce: Buffer) {
  if (typeof crypto.argon2 !== 'function') throw Error('Vault requires Node 24.7 or later');
  if (
    password.length < 12 ||
    password.length > 1024 ||
    password.includes(10) ||
    password.includes(13)
  )
    throw Error('Use a single passphrase of 12 to 1024 bytes');
  const raw = await promisify(crypto.argon2)('argon2id', {
    message: password,
    nonce,
    memory: 65536,
    passes: 3,
    parallelism: 4,
    tagLength: 32,
  });
  try {
    return await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  } finally {
    raw.fill(0);
  }
}

export async function wrapSecret(input: Buffer, password: Buffer, purpose: 'device' | 'recovery') {
  const header = Buffer.from('mindmem/' + purpose + '/v1\0');
  const nonce = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = await derive(password, nonce);
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: header },
    key,
    input,
  );
  return Buffer.concat([header, nonce, iv, Buffer.from(encrypted)]);
}

export async function unwrapSecret(
  bytes: Uint8Array,
  password: Buffer,
  purpose: 'device' | 'recovery',
) {
  const input = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const header = Buffer.from('mindmem/' + purpose + '/v1\0');
  const offset = header.length;
  if (
    input.length <= offset + 44 ||
    input.length > 16384 ||
    !input.subarray(0, offset).equals(header)
  )
    throw Error('Invalid protected secret');
  const key = await derive(password, input.subarray(offset, offset + 16));
  const iv = input.subarray(offset + 16, offset + 28);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: header },
    key,
    input.subarray(offset + 28),
  );
  return Buffer.from(plain);
}
