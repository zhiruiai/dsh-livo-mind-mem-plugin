import type { FactKind, MemoryMode } from './types.js';
import type { spokenAgreementSource } from '../language/cue-agreement.js';
/** Persisted SQLite columns plus the rank projected by the as-of query. */
export type StoredStateRow = {
    role: string;
    subject: string;
    id: string;
    key: string;
    recorded: number;
    effective: number;
    until_at: number | null;
    audience: string;
    kind: FactKind | 'episode';
    mode: MemoryMode;
    cue: string;
    value: string;
    quote: string;
    r?: number;
};
/** Live authorization attaches transient fields to these rows while evaluating a read. */
export type StateRow = StoredStateRow & {
    retrospective?: boolean;
    spoken?: string;
    speechCondition?: string;
    scene?: ReturnType<typeof spokenAgreementSource>;
};
