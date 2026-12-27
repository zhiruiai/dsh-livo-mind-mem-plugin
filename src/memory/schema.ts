import type { DatabaseSync } from 'node:sqlite';

export type Connection = Pick<
  DatabaseSync,
  'prepare' | 'exec' | 'function' | 'isTransaction' | 'close'
>;

export const tables = [
  'mem_store_identity',
  'mem_receipts',
  'mem_states',
  'mem_boundary_sources',
  'mem_observations',
  'mem_topic_links',
  'mem_topic_batches',
  'mem_erasures',
];

// Optional durable data. Keep legacy and opt-out installations untouched.
export const workflowSchema = `CREATE TABLE mem_workflows (
  role TEXT NOT NULL, subject TEXT NOT NULL, name TEXT NOT NULL,
  recorded INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(role,subject,name)
)`;

export function hasWorkflows(db: Connection) {
  const row = db.prepare("SELECT sql FROM sqlite_schema WHERE name='mem_workflows'").get();
  if (row && row.sql !== workflowSchema) throw Error('Incompatible workflow schema');
  return !!row;
}

// Rebuildable, never part of a migration or backup. A source owns at most
// one embedding, even when the provider or authorization scope changes.
export const vectorSchema = `CREATE TABLE mem_observation_vectors (
  role TEXT NOT NULL, subject TEXT NOT NULL, id TEXT NOT NULL, fingerprint TEXT NOT NULL,
  vector BLOB NOT NULL CHECK(length(vector) BETWEEN 4 AND 32768 AND length(vector)%4=0),
  PRIMARY KEY(role,subject,id),
  FOREIGN KEY(role,subject,id) REFERENCES mem_observations(role,subject,id) ON DELETE CASCADE
) WITHOUT ROWID`;

export function hasVectorIndex(db: Connection) {
  const row = db
    .prepare("SELECT sql FROM sqlite_schema WHERE name='mem_observation_vectors'")
    .get();
  if (row && row.sql !== vectorSchema) throw Error('Incompatible observation vector index');
  return !!row;
}

export function clearVectorIndex(db: Connection) {
  if (hasVectorIndex(db)) db.exec('DROP TABLE mem_observation_vectors');
}

export function requireSchema(db: Connection, exact = false) {
  const found = new Set(
    db
      .prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*'")
      .all()
      .map((r) => r.name),
  );
  if (exact && found.has('mem_observation_vectors') && hasVectorIndex(db))
    found.delete('mem_observation_vectors');
  const durable =
    found.has('mem_workflows') && hasWorkflows(db) ? [...tables, 'mem_workflows'] : tables;
  if (!durable.every((name) => found.has(name)) || (exact && found.size !== durable.length))
    throw Error('Incompatible or incomplete MindMem database');
  return durable;
}

export function configure(db: Connection) {
  db.exec('PRAGMA busy_timeout=10000; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON');
}

export function initializeSchema(db: Connection): void {
  configure(db);
  db.exec(`
      CREATE TABLE IF NOT EXISTS mem_store_identity (
        slot INTEGER PRIMARY KEY CHECK(slot=1), store_id TEXT NOT NULL
      );
      INSERT OR IGNORE INTO mem_store_identity(slot,store_id) VALUES(1,lower(hex(randomblob(16))));
      CREATE TABLE IF NOT EXISTS mem_receipts (
        role TEXT, subject TEXT, id TEXT, digest TEXT, PRIMARY KEY(role,subject,id)
      );
      CREATE TABLE IF NOT EXISTS mem_states (
        role TEXT NOT NULL, subject TEXT NOT NULL, id TEXT NOT NULL, key TEXT NOT NULL,
        recorded INTEGER NOT NULL, effective INTEGER NOT NULL, until_at INTEGER,
        audience TEXT NOT NULL, kind TEXT NOT NULL, mode TEXT NOT NULL, cue TEXT NOT NULL,
        value TEXT NOT NULL, quote TEXT NOT NULL, PRIMARY KEY(role,subject,id,key)
      );
      CREATE INDEX IF NOT EXISTS mem_lookup ON mem_states(role,subject,key,effective DESC,recorded);
      CREATE INDEX IF NOT EXISTS mem_recorded ON mem_states(role,subject,recorded);
      CREATE INDEX IF NOT EXISTS mem_episode_age ON mem_states(role,subject,recorded DESC,id DESC) WHERE kind='episode';
      CREATE TABLE IF NOT EXISTS mem_boundary_sources (
        role TEXT NOT NULL, subject TEXT NOT NULL, id TEXT NOT NULL, key TEXT NOT NULL,
        PRIMARY KEY(role,subject,id,key),
        FOREIGN KEY(role,subject,id,key) REFERENCES mem_states(role,subject,id,key) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS mem_observations (
        role TEXT NOT NULL, subject TEXT NOT NULL, id TEXT NOT NULL, recorded INTEGER NOT NULL,
        expires INTEGER NOT NULL, keys_json TEXT NOT NULL, quote TEXT NOT NULL, PRIMARY KEY(role,subject,id)
      );
      CREATE INDEX IF NOT EXISTS mem_observation_age ON mem_observations(role,subject,recorded DESC,id DESC);
      CREATE TABLE IF NOT EXISTS mem_topic_links (
        role TEXT NOT NULL, subject TEXT NOT NULL, anchor TEXT NOT NULL, start INTEGER NOT NULL,
        length INTEGER NOT NULL, sources TEXT NOT NULL, PRIMARY KEY(role,subject,anchor,start,length),
        FOREIGN KEY(role,subject,anchor) REFERENCES mem_observations(role,subject,id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS mem_topic_batches (
        role TEXT NOT NULL, subject TEXT NOT NULL, last_id TEXT NOT NULL, PRIMARY KEY(role,subject),
        FOREIGN KEY(role,subject,last_id) REFERENCES mem_observations(role,subject,id) ON DELETE CASCADE
      );
      CREATE TRIGGER IF NOT EXISTS mem_topic_forget AFTER DELETE ON mem_observations
      BEGIN
        DELETE FROM mem_topic_links WHERE role=old.role AND subject=old.subject AND
          EXISTS (SELECT 1 FROM json_each(sources) WHERE value=old.id);
      END;
      CREATE TABLE IF NOT EXISTS mem_erasures (
        role TEXT, subject TEXT, key_hash TEXT, cutoff INTEGER NOT NULL, PRIMARY KEY(role,subject,key_hash)
      );
    `);
}
