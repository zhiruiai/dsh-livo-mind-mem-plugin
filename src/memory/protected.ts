import { channel } from 'node:diagnostics_channel';
import { createRequire } from 'node:module';
import { lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import type { StatementSync } from 'node:sqlite';
import { envelopeFor } from './database.js';
import type { Mode } from './keys.js';
import { prepareKey } from './background.js';
import { takePasswordPipe } from './passphrase.js';
import { requireSchema, type Connection } from './schema.js';

declare const MINDMEM_WIN_UNLOCK: boolean;

export function protectedMode(mode: unknown): Mode {
  if (mode !== 'local' && mode !== 'pq' && mode !== 'vault')
    throw Error('Expected local, pq or vault protection');
  return mode;
}

// Only the synchronous subset used by the engine crosses this boundary.
interface CipherDatabase extends Omit<Connection, 'isTransaction'> {
  inTransaction: boolean;
  key(raw: Buffer): number;
  pragma(sql: string, options: { simple: true }): unknown;
}

// Resolve the native constructor once. Connections, keys and plans stay per store.
type CipherDriver = new (path: string, options: object) => CipherDatabase;
let Driver: CipherDriver | undefined;
const sqliteOpen = channel('dsh-mind-mem.sqlite-open');

export function cipherDatabase(path: string, key: Buffer, readonly = false): Connection {
  if (path.trim() !== path || !lstatSync(path).isFile() || key.length !== 32)
    throw Error('Expected a regular database file and a valid key');
  Driver ??= createRequire(import.meta.url)('better-sqlite3-multiple-ciphers') as CipherDriver;
  const db = new Driver(path, { readonly, fileMustExist: true, timeout: 10000 });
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

// The launcher can overlap one verified connection with DSH bootstrap. Keep
// the handoff inside this module, never in the environment or a process cache.
let prepared: ((path: string) => ReturnType<typeof openFile>) | undefined;
export function prepareVault(
  path: string,
  background = typeof MINDMEM_WIN_UNLOCK !== 'undefined' && MINDMEM_WIN_UNLOCK,
) {
  if (prepared) throw Error('Vault startup already in progress');
  const password = takePasswordPipe('unlock');
  if (!password) throw Error('Expected one unlock pipe');
  // A different module instance must fail closed instead of silently starting locked.
  process.env.MINDMEM_UNLOCK_FD = 'prepared';
  const until = performance.now() + 30000;
  const opening = (async () => {
    try {
      const file = lstatSync(path, { bigint: true });
      const envelope = envelopeFor(path);
      // The handoff must recheck the exact bytes used for the unlock.
      return {
        file,
        envelope,
        store: await openFile(path, 'vault', envelope, false, password, background),
      };
    } finally {
      if (password.byteLength) password.fill(0);
    }
  })();
  const expires = setTimeout(() => {
    prepared = undefined;
    void opening.then(({ store }) => store.db.close()).catch(() => {});
  }, 30000).unref();
  prepared = async (requested) => {
    prepared = undefined;
    clearTimeout(expires);
    const { file, envelope, store } = await opening;
    try {
      const current = lstatSync(requested, { bigint: true });
      if (
        performance.now() >= until ||
        resolve(requested) !== resolve(path) ||
        !current.isFile() ||
        file.dev !== current.dev ||
        file.ino !== current.ino ||
        envelope !== envelopeFor(requested)
      )
        throw Error('Vault changed during startup or unlock expired');
      return store;
    } catch (error) {
      store.db.close();
      throw error;
    }
  };
  return opening.then(() => {});
}

export async function openProtected(
  path: string,
  mode: unknown,
  readonly = false,
  password?: Buffer,
) {
  if (mode === 'vault' && !readonly && !password && process.env.MINDMEM_UNLOCK_FD === 'prepared') {
    delete process.env.MINDMEM_UNLOCK_FD;
    if (!prepared) throw Error('No matching vault startup or unlock expired');
    return prepared(path);
  }
  return openFile(path, protectedMode(mode), envelopeFor(path), readonly, password);
}

async function openFile(
  path: string,
  policy: Mode,
  envelope: string | undefined,
  readonly: boolean,
  password?: Buffer,
  background = false,
) {
  if (!envelope || !lstatSync(path).size) throw Error('Missing encrypted store or key envelope');
  // A DSH terminal may have its own reader. Only the standalone launcher and
  // storage CLI may prompt. Never let the host treat a password as a message.
  const keys = background
    ? undefined
    : (createRequire(import.meta.url)('./keys.js') as typeof import('./keys.js'));
  const piped = policy === 'vault' && !password ? takePasswordPipe('unlock') : undefined;
  if (policy === 'vault' && !password && !piped)
    throw Error('Start the vault with scripts/vault.mjs or a private unlock pipe');
  const { key, storeId, recoveryRecipient } = await (
    background && password && policy === 'vault'
      ? prepareKey(envelope, password)
      : keys!.unlockKeys(envelope, policy, 'live', undefined, password ?? piped)
  ).finally(() => piped?.fill(0));
  try {
    // A preloaded vault can reach SQLite well before the plugin's open operation.
    sqliteOpen.publish(policy === 'vault' ? 'vault' : 'primary');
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
