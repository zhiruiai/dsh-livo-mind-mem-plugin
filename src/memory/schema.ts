import type { DatabaseSync } from 'node:sqlite';

export function initializeSchema(db: DatabaseSync): void {
  db.exec(`
      PRAGMA busy_timeout=10000;
      PRAGMA foreign_keys=ON;
      PRAGMA secure_delete=ON;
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
