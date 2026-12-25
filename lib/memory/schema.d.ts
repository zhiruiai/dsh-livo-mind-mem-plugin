import type { DatabaseSync } from 'node:sqlite';
export type Connection = Pick<DatabaseSync, 'prepare' | 'exec' | 'function' | 'isTransaction' | 'close'>;
export declare const tables: string[];
export declare const vectorSchema = "CREATE TABLE mem_observation_vectors (\n  role TEXT NOT NULL, subject TEXT NOT NULL, id TEXT NOT NULL, fingerprint TEXT NOT NULL,\n  vector BLOB NOT NULL CHECK(length(vector) BETWEEN 4 AND 32768 AND length(vector)%4=0),\n  PRIMARY KEY(role,subject,id),\n  FOREIGN KEY(role,subject,id) REFERENCES mem_observations(role,subject,id) ON DELETE CASCADE\n) WITHOUT ROWID";
export declare function hasVectorIndex(db: Connection): boolean;
export declare function clearVectorIndex(db: Connection): void;
export declare function requireSchema(db: Connection, exact?: boolean): void;
export declare function configure(db: Connection): void;
export declare function initializeSchema(db: Connection): void;
