import { randomBytes, randomUUID } from 'node:crypto';
import { channel } from 'node:diagnostics_channel';
import { createRequire } from 'node:module';
import { unwrapSecret, wrapSecret } from './passphrase.js';
const requireNative = createRequire(import.meta.url);
const nativeDevice = typeof MINDMEM_WIN_UNLOCK !== 'undefined' && MINDMEM_WIN_UNLOCK;
const dpapi = () => nativeDevice
    ? requireNative('@primno/dpapi/prebuilds/win32-x64/@primno+dpapi.node')
    : requireNative('@primno/dpapi').Dpapi;
const domain = Buffer.from('mindmem/key-envelope/v1');
export async function recoveryRecipient(identity) {
    try {
        if (!identity.startsWith('AGE-SECRET-KEY-PQ-1'))
            throw Error();
        return await (await import('age-encryption')).identityToRecipient(identity);
    }
    catch {
        throw Error('Invalid post-quantum recovery identity');
    }
}
export async function createRecovery() {
    const identity = await (await import('age-encryption')).generateIdentity();
    return { identity, recipient: await recoveryRecipient(identity) };
}
async function protect(bytes, binding = domain) {
    if (process.platform === 'linux') {
        const { seal } = await import('./linux-device.js');
        return (await seal(bytes, binding)).toString('base64');
    }
    if (process.platform !== 'win32')
        throw Error();
    return Buffer.from(dpapi().protectData(bytes, binding, 'CurrentUser')).toString('base64');
}
function decode(s) {
    if (typeof s !== 'string')
        throw Error();
    const bytes = Buffer.from(s, 'base64');
    if (!bytes.length || bytes.toString('base64') !== s)
        throw Error();
    return bytes;
}
async function unprotect(blob, binding = domain) {
    if (process.platform === 'linux')
        return (await import('./linux-device.js')).unseal(decode(blob), binding);
    if (process.platform !== 'win32')
        throw Error();
    return dpapi().unprotectData(decode(blob), binding, 'CurrentUser');
}
// The 32-byte field is a fresh database key, or the digest itself for a checkpoint.
// Callers own the returned buffer and must clear it after keying the connection.
export async function createKeys(mode, storeId, recipient, purpose = 'live', digest, password) {
    if (!/^[0-9a-f]{32}$/.test(storeId))
        throw Error('Invalid store identity');
    if (purpose === 'checkpoint' ? !digest || !/^[0-9a-f]{64}$/.test(digest) : digest !== undefined)
        throw Error('Invalid checkpoint digest');
    const key = digest ? Buffer.from(digest, 'hex') : randomBytes(32);
    const meta = { format: domain.toString(), mode, purpose, storeId, id: randomUUID(), recipient };
    const payload = Buffer.concat([key, Buffer.from(JSON.stringify(meta))]);
    try {
        let body, device;
        if (mode === 'local' && recipient === undefined) {
            body = await protect(payload);
        }
        else if ((mode === 'pq' || mode === 'vault') && recipient?.startsWith('age1pq1')) {
            const { Encrypter } = await import('age-encryption');
            const enc = new Encrypter();
            const pair = purpose === 'live' ? await createRecovery() : undefined;
            if (pair)
                enc.addRecipient(pair.recipient);
            enc.addRecipient(recipient);
            const sealed = Buffer.from(await enc.encrypt(payload));
            body = sealed.toString('base64');
            if (pair) {
                // Bind the device identity to this exact ciphertext. Backups have no device slot.
                const secret = Buffer.from(pair.identity);
                try {
                    if (mode === 'vault') {
                        if (!password)
                            throw Error();
                        device = await protect(await wrapSecret(secret, password, 'device'), sealed);
                    }
                    else
                        device = await protect(secret, sealed);
                }
                finally {
                    secret.fill(0);
                }
            }
        }
        else
            throw Error();
        return { key, envelope: JSON.stringify({ mode, body, device }) };
    }
    catch {
        key.fill(0);
        throw Error('Cannot protect memory key; check encryption support and recovery recipient');
    }
    finally {
        payload.fill(0);
    }
}
async function decrypt(sealed, identity) {
    const { Decrypter } = await import('age-encryption');
    const dec = new Decrypter();
    dec.addIdentity(identity);
    return dec.decrypt(sealed);
}
export async function unlockKeys(envelope, mode, purpose = 'live', recoveryIdentity, password) {
    let payload;
    try {
        if (envelope.length > 16384)
            throw Error();
        const { mode: actual, body, device } = JSON.parse(envelope);
        if (mode !== actual ||
            (purpose !== 'live' && device !== undefined) ||
            envelope !== JSON.stringify({ mode, body, device }))
            throw Error();
        if (mode === 'local' && device === undefined && recoveryIdentity === undefined) {
            payload = await unprotect(body);
        }
        else if (mode === 'pq' || mode === 'vault') {
            const sealed = decode(body);
            if (recoveryIdentity !== undefined) {
                payload = await decrypt(sealed, recoveryIdentity);
            }
            else {
                if (purpose !== 'live')
                    throw Error();
                let secret = await unprotect(device, sealed);
                try {
                    if (mode === 'vault') {
                        if (!password)
                            throw Error();
                        // Load the JS hybrid provider while Argon2id runs in the worker pool.
                        const pending = Promise.allSettled([
                            unwrapSecret(secret, password, 'device'),
                            nativeDevice ? undefined : import('age-encryption'),
                        ]);
                        const phase = channel('dsh-mind-mem.unlock');
                        phase.publish('sent');
                        const [opened, loaded] = await pending;
                        phase.publish('back');
                        if (opened.status === 'rejected')
                            throw opened.reason;
                        secret.fill(0);
                        secret = opened.value;
                        if (loaded.status === 'rejected')
                            throw loaded.reason;
                    }
                    payload = nativeDevice
                        ? requireNative('./device.node').open(secret, sealed)
                        : await decrypt(sealed, new TextDecoder().decode(secret));
                }
                finally {
                    secret.fill(0);
                }
            }
        }
        else
            throw Error();
        if (!payload || payload.length <= 32)
            throw Error();
        const meta = JSON.parse(new TextDecoder().decode(payload.subarray(32)));
        if (meta.format !== domain.toString() ||
            meta.mode !== mode ||
            meta.purpose !== purpose ||
            typeof meta.storeId !== 'string' ||
            !/^[0-9a-f]{32}$/.test(meta.storeId) ||
            (mode !== 'local' && !meta.recipient?.startsWith('age1pq1')) ||
            (recoveryIdentity !== undefined &&
                meta.recipient !== (await recoveryRecipient(recoveryIdentity))))
            throw Error();
        return {
            key: Buffer.from(payload.subarray(0, 32)),
            storeId: meta.storeId,
            recoveryRecipient: meta.recipient,
        };
    }
    catch {
        throw Error('Cannot unlock memory key; check mode, device or recovery identity');
    }
    finally {
        payload?.fill(0);
    }
}
