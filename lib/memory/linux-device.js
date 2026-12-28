import { execFile } from 'node:child_process';
import { randomBytes, subtle } from 'node:crypto';
import { constants } from 'node:fs';
import { open, readlink } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { promisify } from 'node:util';
// Only the device wrapper is platform-specific. The recovery recipient and
// portable backup format never depend on the service account or keyring.
const version = Buffer.from('MML1');
const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
function requirePrivate(stat, systemd) {
    // systemd can use a named ACL for User= rather than chown. The ACL mask
    // then appears as group bits. Trust this only inside its root-owned mount.
    const mode = stat.mode & 0o777;
    if (systemd && stat.uid === 0 && mode === (stat.isDirectory() ? 0o550 : 0o440))
        return;
    if (stat.uid !== process.geteuid() || mode & 0o077)
        throw Error();
}
async function credential(dir) {
    if (!isAbsolute(dir))
        throw Error();
    const parent = await open(dir, flags | constants.O_DIRECTORY);
    try {
        const path = `/proc/self/fd/${parent.fd}`;
        const owner = await parent.stat();
        const systemd = owner.uid === 0 && /^\/run\/credentials\/[^/]+$/.test(await readlink(path));
        requirePrivate(owner, systemd);
        // Pin the checked directory while opening the credential without following links.
        const file = await open(path + '/mindmem.key', flags);
        try {
            const stat = await file.stat();
            requirePrivate(stat, systemd);
            if (!stat.isFile() || stat.nlink !== 1 || stat.size !== 32)
                throw Error();
            const bytes = Buffer.alloc(33);
            try {
                if ((await file.read(bytes)).bytesRead !== 32)
                    throw Error();
                return Buffer.from(bytes.subarray(0, 32));
            }
            finally {
                bytes.fill(0);
            }
        }
        finally {
            await file.close();
        }
    }
    finally {
        await parent.close();
    }
}
async function keyring() {
    const id = process.env.MINDMEM_KEYRING_ID;
    if (!id || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id))
        throw Error();
    const { stdout } = await promisify(execFile)('/usr/bin/secret-tool', ['lookup', 'application', 'mindmem', 'device', id], { encoding: 'buffer', timeout: 5000, killSignal: 'SIGKILL', maxBuffer: 256 });
    try {
        const hex = stdout.toString('latin1');
        if (!/^[a-f0-9]{64}$/.test(hex))
            throw Error();
        return Buffer.from(hex, 'hex');
    }
    finally {
        stdout.fill(0);
    }
}
async function deviceKey() {
    const dir = process.env.CREDENTIALS_DIRECTORY;
    // A missing or invalid service credential must never trigger a desktop prompt.
    const bytes = dir === undefined ? await keyring() : await credential(dir);
    try {
        return await subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
    }
    finally {
        bytes.fill(0);
    }
}
export async function seal(bytes, binding) {
    const iv = randomBytes(12);
    const additionalData = Buffer.concat([version, binding]);
    const data = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, await deviceKey(), bytes);
    return Buffer.concat([version, iv, Buffer.from(data)]);
}
export async function unseal(blob, binding) {
    if (blob.length <= 32 || !blob.subarray(0, 4).equals(version))
        throw Error();
    const iv = blob.subarray(4, 16);
    const additionalData = Buffer.concat([version, binding]);
    const data = await subtle.decrypt({ name: 'AES-GCM', iv, additionalData }, await deviceKey(), blob.subarray(16));
    return Buffer.from(data);
}
