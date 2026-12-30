#!/usr/bin/env node
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { chmod, copyFile, link, lstat, mkdtemp, open, readFile, realpath, rm, writeFile, } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { envelopeFor, suffix } from './database.js';
import { createKeys, createRecovery, recoveryRecipient, unlockKeys } from './keys.js';
import { readPassword, unwrapSecret, wrapSecret } from './passphrase.js';
import { cipherDatabase, openProtected, protectedMode } from './protected.js';
import { clearVectorIndex, initializeSchema, requireSchema, workflowSchema, } from './schema.js';
const snapshotFormat = 'dsh-mind-mem/erasures/v1';
function inspect(db, fullCheck) {
    const owner = !db.isTransaction;
    if (owner)
        db.exec('PRAGMA trusted_schema=OFF; BEGIN');
    try {
        requireSchema(db);
        if (fullCheck &&
            (db.prepare('PRAGMA integrity_check(1)').get()?.integrity_check !== 'ok' ||
                db.prepare('PRAGMA foreign_key_check').get()))
            throw Error('SQLite integrity check failed');
        const storeId = db
            .prepare('SELECT store_id FROM mem_store_identity WHERE slot=1')
            .get()?.store_id;
        if (typeof storeId !== 'string' || !/^[0-9a-f]{32}$/u.test(storeId))
            throw Error('Invalid store identity');
        const hash = createHash('sha256');
        const tombstones = db.prepare('SELECT role,subject,key_hash,cutoff FROM mem_erasures ORDER BY role,subject,key_hash');
        for (const r of tombstones.iterate())
            hash.update(JSON.stringify([r.role, r.subject, r.key_hash, r.cutoff]) + '\n');
        return { format: snapshotFormat, storeId, erasuresSha256: hash.digest('hex') };
    }
    finally {
        if (owner)
            db.exec('ROLLBACK');
    }
}
function checkFile(path, fullCheck) {
    const db = new DatabaseSync(path, { readOnly: true });
    try {
        return inspect(db, fullCheck);
    }
    finally {
        db.close();
    }
}
async function fileHash(path) {
    const hash = createHash('sha256');
    for await (const block of createReadStream(path))
        hash.update(block);
    return hash.digest('hex');
}
async function requireUnused(path) {
    for (const suffix of ['', '-wal', '-shm', '-journal', '.sealed']) {
        try {
            await lstat(path + suffix);
        }
        catch (error) {
            if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
                continue;
            throw error;
        }
        throw Error('Choose a new destination without an existing file or SQLite sidecar');
    }
}
// Publish only a complete, validated file. The hard link also makes concurrent
// invocations create-only and leaves existing database readers on their own file.
async function publish(destination, makeFile) {
    const path = resolve(destination);
    await requireUnused(path);
    const dir = await mkdtemp(join(dirname(path), '.mind-mem-'));
    const staged = join(dir, 'snapshot');
    try {
        const empty = await open(staged, 'wx', 0o600);
        await empty.close();
        const result = await makeFile(staged);
        await chmod(staged, 0o600);
        const file = await open(staged, 'r+');
        try {
            await file.sync();
        }
        finally {
            await file.close();
        }
        await requireUnused(path);
        const paired = !!envelopeFor(staged);
        if (paired)
            await link(staged + suffix, path + suffix);
        try {
            await link(staged, path);
        }
        catch (error) {
            if (paired) {
                const a = await lstat(staged + suffix, { bigint: true });
                const b = await lstat(path + suffix, { bigint: true });
                if (a.ino && a.ino === b.ino && a.dev === b.dev)
                    await rm(path + suffix);
            }
            throw error;
        }
        if (process.platform !== 'win32') {
            const parent = await open(dirname(path), 'r');
            try {
                await parent.sync();
            }
            finally {
                await parent.close();
            }
        }
        return result;
    }
    finally {
        await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    }
}
// Stream a consistent snapshot between independent connections. The destination
// is keyed before its first page. Never use an unkeyed intermediate for encrypted data.
function transfer(db, storeId, source) {
    initializeSchema(db);
    db.exec('BEGIN IMMEDIATE; DELETE FROM mem_store_identity');
    if (!source)
        db.prepare('INSERT INTO mem_store_identity VALUES(1,?)').run(storeId);
    else {
        for (const table of requireSchema(source, true)) {
            if (table === 'mem_workflows')
                db.exec(workflowSchema);
            const columns = (conn) => conn
                .prepare('PRAGMA table_info(' + table + ')')
                .all()
                .map((r) => r.name);
            const names = columns(db);
            if (JSON.stringify(names) !== JSON.stringify(columns(source)))
                throw Error('Incompatible memory schema');
            const put = db.prepare('INSERT INTO ' + table + ' VALUES(' + names.map(() => '?').join(',') + ')');
            for (const row of source.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').iterate())
                put.run(...Object.values(row));
        }
    }
    db.exec('COMMIT');
}
function verifyCopy(db, source) {
    const info = inspect(db, true);
    if (source) {
        const digest = (conn) => {
            const hash = createHash('sha256');
            for (const table of requireSchema(conn, true)) {
                hash.update(table);
                for (const row of conn.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').iterate())
                    hash.update(JSON.stringify(Object.values(row)) + '\n');
            }
            return hash.digest('hex');
        };
        if (digest(db) !== digest(source))
            throw Error('Memory copy mismatch');
    }
    return info;
}
async function destinationKeys(mode, file, ask) {
    if ((mode !== 'local') !== !!file)
        throw Error('Provide an offline key for pq or vault');
    if (!file)
        return { mode };
    const stat = await lstat(file);
    if (!stat.isFile() || stat.size > 16384)
        throw Error('Invalid recovery file');
    const data = await readFile(file);
    try {
        if (data.indexOf('AGE-SECRET-KEY-PQ-1') === 0) {
            if (mode === 'vault')
                throw Error('Vault requires a new protected recovery key');
            return { mode, identity: data.toString().trim() };
        }
        const recovery = await ask('recovery', false);
        const clear = await unwrapSecret(data, recovery, 'recovery');
        try {
            const password = mode === 'vault' ? await ask('new', true) : undefined;
            if (password?.equals(recovery))
                throw Error('Choose different device and recovery passphrases');
            return { mode, identity: clear.toString(), password };
        }
        finally {
            clear.fill(0);
        }
    }
    finally {
        data.fill(0);
    }
}
async function provision(staged, { mode, identity, password }, source) {
    const recipient = identity ? await recoveryRecipient(identity) : undefined;
    const storeId = source ? inspect(source, true).storeId : randomBytes(16).toString('hex');
    const { key, envelope } = await createKeys(mode, storeId, recipient, 'live', undefined, password);
    try {
        const db = cipherDatabase(staged, key);
        try {
            transfer(db, storeId, source);
            // Switch only while we own the unpublished live file. Backups stay standalone.
            if (db.prepare('PRAGMA journal_mode=WAL').get()?.journal_mode !== 'wal')
                throw Error('Encrypted database requires local WAL support');
        }
        finally {
            db.close();
        }
        await writeFile(staged + suffix, envelope, { flag: 'wx', mode: 0o600, flush: true });
        if (identity) {
            const recovery = await unlockKeys(envelope, mode, 'live', identity);
            try {
                if (!recovery.key.equals(key))
                    throw Error('Recovery verification failed');
            }
            finally {
                recovery.key.fill(0);
            }
        }
    }
    finally {
        key.fill(0);
    }
    const { db } = await openProtected(staged, mode, true, password);
    try {
        return { mode, ...verifyCopy(db, source) };
    }
    finally {
        db.close();
    }
}
async function snapshot(staged, source) {
    const { mode, storeId, recoveryRecipient } = source;
    const { key, envelope } = await createKeys(mode, storeId, recoveryRecipient, 'backup');
    const file = staged + '.data';
    try {
        const handle = await open(file, 'wx', 0o600);
        await handle.close();
        const db = cipherDatabase(file, key);
        try {
            transfer(db, storeId, source.db);
        }
        finally {
            db.close();
        }
        const copy = cipherDatabase(file, key, true);
        try {
            verifyCopy(copy, source.db);
        }
        finally {
            copy.close();
        }
    }
    finally {
        key.fill(0);
    }
    // One bounded JSON header followed by a standalone encrypted SQLite file.
    await writeFile(staged, envelope + '\n');
    await pipeline(createReadStream(file), createWriteStream(staged, { flags: 'a' }));
}
async function restore(ask, snapshot, checkpoint, sha256, destination, identityPath) {
    if (!/^[a-f0-9]{64}$/iu.test(sha256))
        throw Error('Provide the SHA-256 from the backup receipt');
    const stamp = await readFile(checkpoint, 'utf8');
    const parsed = JSON.parse(stamp);
    return publish(destination, async (staged) => {
        const packed = parsed?.mode === undefined ? staged : staged + '.pack';
        await copyFile(snapshot, packed);
        if ((await fileHash(packed)) !== sha256.toLowerCase())
            throw Error('Snapshot SHA-256 mismatch');
        const receipt = { restored: true, sha256: sha256.toLowerCase() };
        if (packed === staged) {
            if (identityPath ||
                parsed?.format !== snapshotFormat ||
                !/^[a-f0-9]{32}$/u.test(parsed.storeId) ||
                !/^[a-f0-9]{64}$/u.test(parsed.erasuresSha256))
                throw Error('Invalid erasure checkpoint');
            const info = checkFile(staged, true);
            if (info.storeId !== parsed.storeId || info.erasuresSha256 !== parsed.erasuresSha256)
                throw Error('Snapshot and erasure checkpoint disagree; use a backup from the same store after its latest erasure');
            return { ...receipt, ...info };
        }
        const mode = protectedMode(parsed.mode);
        const target = await destinationKeys(mode, identityPath, ask);
        const { identity } = target;
        const head = Buffer.alloc(16385), fd = await open(packed, 'r');
        try {
            await fd.read(head);
        }
        finally {
            await fd.close();
        }
        const end = head.indexOf(10);
        if (end < 1)
            throw Error('Invalid backup envelope');
        const latest = await unlockKeys(stamp, mode, 'checkpoint', identity);
        const digest = latest.key.toString('hex');
        latest.key.fill(0);
        const { key, storeId } = await unlockKeys(head.toString('utf8', 0, end), mode, 'backup', identity);
        const data = staged + '.data';
        try {
            await pipeline(createReadStream(packed, { start: end + 1 }), createWriteStream(data, { flags: 'wx', mode: 0o600 }));
            const db = cipherDatabase(data, key, true);
            try {
                const info = inspect(db, true);
                if (info.storeId !== storeId ||
                    storeId !== latest.storeId ||
                    info.erasuresSha256 !== digest)
                    throw Error('Snapshot and erasure checkpoint disagree');
                return { ...receipt, ...(await provision(staged, target, db)) };
            }
            finally {
                db.close();
            }
        }
        finally {
            key.fill(0);
        }
    });
}
export async function storageCommand(args, reader = readPassword) {
    const secrets = [];
    try {
        return await execute(args, async (purpose, confirm) => {
            const bytes = await reader(purpose, confirm);
            secrets.push(bytes);
            return bytes;
        });
    }
    finally {
        for (const bytes of secrets)
            bytes.fill(0);
    }
}
async function execute([action, ...args], ask) {
    if (action === 'keygen' &&
        !args[0]?.startsWith('-') &&
        (args.length === 1 || (args.length === 2 && args[1] === '--protected'))) {
        const { identity, recipient } = await createRecovery();
        const plain = Buffer.from(identity + (args[1] ? '' : '\n'));
        try {
            const file = args[1]
                ? await wrapSecret(plain, await ask('recovery', true), 'recovery')
                : plain;
            await writeFile(args[0], file, { flag: 'wx', mode: 0o600, flush: true });
        }
        finally {
            plain.fill(0);
        }
        return { recipientSha256: createHash('sha256').update(recipient).digest('hex') };
    }
    const [path, target] = args;
    if (action === 'init' && (args.length === 2 || args.length === 3))
        return publish(path, async (staged) => provision(staged, await destinationKeys(protectedMode(target), args[2], ask)));
    if (action === 'restore' && (args.length === 4 || args.length === 5))
        return restore(ask, path, target, args[2], args[3], args[4]);
    if (!path ||
        !((action === 'check' && args.length === 1) ||
            (action === 'migrate' && (args.length === 3 || args.length === 4)) ||
            (['backup', 'decrypt', 'checkpoint'].includes(action) && args.length === 2)))
        throw Error('Usage: mindmem-storage keygen NEW_KEY [--protected] | init NEW_DB local|pq|vault [KEY] | migrate DB NEW_DB local|pq|vault [KEY] | decrypt DB NEW_DB | check DB | backup DB NEW_SNAPSHOT | checkpoint DB NEW_CHECKPOINT | restore SNAPSHOT CHECKPOINT SHA256 NEW_DB [KEY]');
    const envelope = envelopeFor(path);
    const readOnly = action !== 'migrate' && action !== 'decrypt';
    if (!readOnly && !(await lstat(path)).isFile())
        throw Error('Expected a regular database file');
    const next = action === 'migrate' ? await destinationKeys(protectedMode(args[2]), args[3], ask) : undefined;
    const mode = envelope && protectedMode(JSON.parse(envelope).mode);
    const secured = mode
        ? await openProtected(path, mode, readOnly, mode === 'vault' ? await ask('unlock', false) : undefined)
        : undefined;
    const db = secured?.db ?? new DatabaseSync(path, { readOnly });
    try {
        db.exec('PRAGMA trusted_schema=OFF; ' + (readOnly ? 'BEGIN' : 'BEGIN IMMEDIATE'));
        const info = inspect(db, action !== 'checkpoint');
        if (action === 'check')
            return { integrity: 'ok', ...(secured && { mode: secured.mode }), ...info };
        return await publish(target, async (staged) => {
            if (next)
                return provision(staged, next, db);
            if (action === 'checkpoint') {
                let content = JSON.stringify(info) + '\n';
                if (secured) {
                    const stamp = await createKeys(secured.mode, info.storeId, secured.recoveryRecipient, 'checkpoint', info.erasuresSha256);
                    stamp.key.fill(0);
                    content = stamp.envelope;
                }
                await writeFile(staged, content);
                return info;
            }
            if (action === 'decrypt') {
                if (!secured)
                    throw Error('No encrypted store');
                const copy = new DatabaseSync(staged);
                try {
                    transfer(copy, info.storeId, db);
                    return verifyCopy(copy, db);
                }
                finally {
                    copy.close();
                }
            }
            if (secured)
                await snapshot(staged, secured);
            else {
                await backup(db, staged);
                const copy = new DatabaseSync(staged);
                try {
                    copy.exec('PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON');
                    clearVectorIndex(copy);
                }
                finally {
                    copy.close();
                }
                checkFile(staged, true);
            }
            return { ...info, sha256: await fileHash(staged) };
        });
    }
    finally {
        db.close();
    }
}
export async function storageCli() {
    try {
        console.log(JSON.stringify(await storageCommand(process.argv.slice(2))));
    }
    catch (error) {
        const message = error instanceof Error ? error.message : '';
        console.error(message.startsWith('Usage:') || /^[A-Za-z ;0-9-]{3,160}$/.test(message)
            ? message
            : 'Storage failed; verify inputs, permissions, key and protection mode');
        process.exitCode = 1;
    }
}
if (process.argv[1] &&
    process.argv[1] !== '-' &&
    (await realpath(process.argv[1])) === (await realpath(fileURLToPath(import.meta.url))))
    await storageCli();
