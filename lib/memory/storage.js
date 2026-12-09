#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { chmod, copyFile, link, lstat, mkdtemp, open, readFile, realpath, rm, writeFile, } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
const snapshotFormat = 'dsh-mind-mem/erasures/v1';
const tables = [
    'mem_store_identity',
    'mem_receipts',
    'mem_states',
    'mem_boundary_sources',
    'mem_observations',
    'mem_topic_links',
    'mem_topic_batches',
    'mem_erasures',
];
function inspect(db, fullCheck) {
    db.exec('PRAGMA trusted_schema=OFF; BEGIN');
    try {
        const found = new Set(db
            .prepare("SELECT name FROM sqlite_schema WHERE type='table'")
            .all()
            .map((r) => r.name));
        if (!tables.every((name) => found.has(name)))
            throw Error('Expected a mind-mem database initialized by version 0.7 or later');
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
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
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
        await link(staged, path);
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
export async function storageCommand([action, ...args]) {
    if (action === 'check' && args.length === 1)
        return { integrity: 'ok', ...checkFile(args[0], true) };
    if (action === 'checkpoint' && args.length === 2) {
        const stamp = checkFile(args[0], false);
        return publish(args[1], async (staged) => {
            await writeFile(staged, JSON.stringify(stamp) + '\n');
            return stamp;
        });
    }
    if (action === 'backup' && args.length === 2) {
        return publish(args[1], async (staged) => {
            const source = new DatabaseSync(args[0], { readOnly: true });
            try {
                await backup(source, staged);
            }
            finally {
                source.close();
            }
            // Distribute one closed SQLite file even when the source uses WAL.
            const copy = new DatabaseSync(staged);
            try {
                copy.exec('PRAGMA journal_mode=DELETE');
            }
            finally {
                copy.close();
            }
            return { ...checkFile(staged, true), sha256: await fileHash(staged) };
        });
    }
    if (action === 'restore' && args.length === 4) {
        const [snapshot, checkpoint, sha256, destination] = args;
        if (!/^[a-f0-9]{64}$/iu.test(sha256))
            throw Error('Provide the SHA-256 from the backup receipt');
        const stamp = JSON.parse(await readFile(checkpoint, 'utf8'));
        if (stamp?.format !== snapshotFormat ||
            !/^[a-f0-9]{32}$/u.test(stamp.storeId) ||
            !/^[a-f0-9]{64}$/u.test(stamp.erasuresSha256))
            throw Error('Invalid erasure checkpoint');
        return publish(destination, async (staged) => {
            await copyFile(snapshot, staged);
            if ((await fileHash(staged)) !== sha256.toLowerCase())
                throw Error('Snapshot SHA-256 mismatch');
            const info = checkFile(staged, true);
            if (info.storeId !== stamp.storeId || info.erasuresSha256 !== stamp.erasuresSha256) {
                throw Error('Snapshot and erasure checkpoint disagree; use a backup from the same store after its latest erasure');
            }
            return { restored: true, sha256: sha256.toLowerCase(), ...info };
        });
    }
    throw Error('Usage: mindmem-storage check DB | backup DB NEW_SNAPSHOT | checkpoint DB NEW_CHECKPOINT | restore SNAPSHOT CHECKPOINT SHA256 NEW_DB');
}
if (process.argv[1] &&
    (await realpath(process.argv[1])) === (await realpath(fileURLToPath(import.meta.url)))) {
    try {
        console.log(JSON.stringify(await storageCommand(process.argv.slice(2))));
    }
    catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
    }
}
