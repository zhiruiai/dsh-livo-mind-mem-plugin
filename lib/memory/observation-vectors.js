import { hasVectorIndex, vectorSchema } from './schema.js';
// The public stateOrigin token is not itself a database capability.
export const vectorViews = new WeakMap();
// Only full observations from an already authorized snapshot are eligible.
// Neither questions nor source text are retained here.
export class ObservationVectors {
    epoch;
    #pending = new Map();
    constructor(epoch) {
        this.epoch = epoch;
    }
    read(db, role, subject, docs) {
        const keys = docs.flatMap(({ id, fingerprint }) => (id ? [[id, fingerprint]] : []));
        const hits = new Map();
        if (keys.length && hasVectorIndex(db)) {
            const rows = db.prepare(`SELECT v.fingerprint, v.vector
        FROM json_each(?) requested CROSS JOIN mem_observation_vectors v
        WHERE v.role=? AND v.subject=? AND v.id=json_extract(requested.value,'$[0]')
          AND v.fingerprint=json_extract(requested.value,'$[1]')`);
            for (const { fingerprint, vector } of rows.iterate(JSON.stringify(keys), role, subject)) {
                if (!(vector instanceof Uint8Array) || vector.length > 32768 || vector.length % 4)
                    continue;
                const values = new Float32Array(Uint8Array.from(vector).buffer);
                let norm = 0;
                for (let i = 0; i < values.length; i++)
                    norm += values[i] * values[i];
                if (Math.abs(norm - 1) < 1e-5)
                    hits.set(String(fingerprint), values);
            }
        }
        return {
            hits,
            stage: (fresh) => {
                for (const [id, fingerprint] of keys) {
                    const vector = fresh.get(fingerprint);
                    if (vector)
                        this.#pending.set(JSON.stringify([role, subject, id]), [
                            role,
                            subject,
                            id,
                            fingerprint,
                            vector,
                        ]);
                }
                while (this.#pending.size > 4096)
                    this.#pending.delete(this.#pending.keys().next().value);
            },
        };
    }
    // Flush on clean close. Writing while ranking would change total_changes()
    // and invalidate the reader's own snapshot. Local retention may since have
    // pruned a source, so only insert rows still owned by the live archive.
    flush(db, currentEpoch) {
        if (!this.#pending.size || db.isTransaction)
            return;
        try {
            // The connection is closing. Do not queue optional work behind a writer.
            db.exec('PRAGMA busy_timeout=0; BEGIN IMMEDIATE');
            if (this.epoch === currentEpoch()) {
                if (!hasVectorIndex(db))
                    db.exec(vectorSchema);
                const put = db.prepare(`INSERT OR REPLACE INTO mem_observation_vectors
          SELECT role,subject,id,?,? FROM mem_observations WHERE role=? AND subject=? AND id=?`);
                for (const [role, subject, id, fingerprint, vector] of this.#pending.values())
                    put.run(fingerprint, Buffer.from(vector.buffer), role, subject, id);
            }
            db.exec('COMMIT');
        }
        catch {
            // This cache is disposable. Never turn a successful read into a failed close.
            if (db.isTransaction)
                db.exec('ROLLBACK');
        }
    }
}
