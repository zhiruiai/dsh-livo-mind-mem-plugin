import { createRequire } from 'node:module';
import { lstatSync } from 'node:fs';
import type { StatementSync } from 'node:sqlite';
import { envelopeFor } from './database.js';
import { unlockKeys } from './keys.js';
import { requireSchema, type Connection } from './schema.js';

export function protectedMode(mode: unknown): 'local' | 'pq' {
  if (mode !== 'local' && mode !== 'pq') throw Error('Expected local or pq protection');
  return mode;
}

// Only the synchronous subset used by the engine crosses this boundary.
interface CipherDatabase extends Omit<Connection, 'isTransaction'> {
  inTransaction: boolean;
  key(raw: Buffer): number;
  pragma(sql: string, options: { simple: true }): unknown;
}

export function cipherDatabase(path: string, key: Buffer, readonly = false): Connection {
  if (path.trim() !== path || !lstatSync(path).isFile() || key.length !== 32)
    throw Error('Expected a regular database file and a valid key');
  const Driver = createRequire(import.meta.url)('better-sqlite3-multiple-ciphers');
  const db: CipherDatabase = new Driver(path, { readonly, fileMustExist: true, timeout: 10000 });
  const raw = Buffer.concat([Buffer.from('raw:bin:'), key]);
  try {
    db.exec('PRAGMA cipher=sqlcipher; PRAGMA legacy=4');
    const setting = (name: string) => db.pragma(name, { simple: true });
    if (
      setting('cipher') !== 'sqlcipher' ||
      setting('legacy') !== '4' ||
      setting('hmac_use') !== '1' ||
      setting('hmac_check') !== '1' ||
      db.key(raw) !== 0
    )
      throw Error('Encrypted SQLite driver unavailable');
    // The bundled driver's WAL default is NORMAL. Keep durable commits on all connections.
    db.exec('PRAGMA temp_store=MEMORY; PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL');
    if (setting('temp_store') !== 2 || setting('synchronous') !== 2)
      throw Error('Unsafe SQLite connection settings');
    // Reuse a bounded set of connection-local plans. Never share an active iterator.
    const plans = new Map<string, StatementSync>();
    return {
      exec: db.exec.bind(db),
      prepare(sql) {
        const plan = plans.get(sql);
        if (plan && !('busy' in plan && plan.busy)) return plan;
        const fresh = db.prepare(sql);
        if (!plan && plans.size < 64) plans.set(sql, fresh);
        return fresh;
      },
      function: db.function.bind(db),
      close() {
        plans.clear();
        db.close();
      },
      get isTransaction() {
        return db.inTransaction;
      },
    };
  } catch (error) {
    db.close();
    throw error;
  } finally {
    raw.fill(0);
  }
}

export async function openProtected(path: string, mode: unknown, readonly = false) {
  const policy = protectedMode(mode);
  const envelope = envelopeFor(path);
  if (!envelope || !lstatSync(path).size) throw Error('Missing encrypted store or key envelope');
  const { key, storeId, recoveryRecipient } = await unlockKeys(envelope, policy);
  try {
    const db = cipherDatabase(path, key, readonly);
    try {
      requireSchema(db, true);
      if (
        db.prepare('SELECT store_id FROM mem_store_identity WHERE slot=1').get()?.store_id !==
        storeId
      )
        throw Error('Wrong encrypted store');
      return { db, storeId, recoveryRecipient, mode: policy };
    } catch {
      db.close();
      throw Error('Cannot verify encrypted store');
    }
  } finally {
    key.fill(0);
  }
}
