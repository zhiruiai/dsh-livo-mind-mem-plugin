export type EvidenceSelector = boolean | 'adaptive';
export interface RerankConfig {
    url?: string;
    model?: string;
    apiKeyEnv?: string;
    timeoutMs?: number;
}
export interface SemanticConfig extends RerankConfig {
    cueOnly?: boolean;
    evidenceMinScore?: number;
    maxStates?: number;
    minMargin?: number;
    minScore?: number;
    observationSearch?: boolean;
    /** Opt in to indexing full observation vectors in the same SQLite store. */
    persistObservations?: boolean;
    passageCandidates?: number;
    recallOnRequest?: boolean;
    rerank?: RerankConfig;
}
