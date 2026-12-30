/** One request's authorization scope and view of event time. All times are epoch milliseconds. */
export interface MemoryRead {
    role: string;
    subject: string;
    audience: readonly string[];
    at: number;
    asOf?: number;
    /** Lower source bound for a follow-up after a change of conversation topic.
     * Only the named starting row may belong to the new topic at the same instant. */
    conversationStart?: {
        at: number;
        id?: string;
    };
    text?: string;
    speaker?: string;
    limit?: number;
    includeEvidence?: boolean;
    instruction?: string;
    selection?: {
        keys: readonly string[];
        use?: string;
        source?: string;
    };
}
export type MemoryMode = 'explicit' | 'adapt';
export type FactKind = 'fact' | 'preference' | 'commitment' | 'event' | 'goal' | 'boundary';
export interface MemoryFact {
    key: string;
    value: string;
    kind?: FactKind;
    mode?: MemoryMode;
    cue?: string;
    quote?: string;
    startDate?: string;
    effectiveAt?: number;
    until?: number | null;
    expectedValue?: string;
}
export interface MemoryWrite extends MemoryRead {
    id: string;
    speaker: string;
    text: string;
    command?: boolean;
    episodes?: boolean;
    captureEpisodes?: 'conversation';
    facts?: MemoryFact[];
    timeZone?: string;
}
export interface ForgetRequest {
    role: string;
    subject: string;
    id: string;
    at: number;
    speaker: string;
    key?: string | null;
    command?: boolean;
}
export interface Evidence {
    id: string;
    at: number;
    text: string;
    speaker?: string;
    key?: string;
    effectiveAt?: number;
    kind?: string;
    sourceForm?: 'whole' | 'excerpt';
}
export interface MemoryState {
    key: string;
    cue: string;
    kind: FactKind | 'episode';
    value: string;
    mode: MemoryMode;
    readonly lexicalScore?: number;
    evidence?: readonly Evidence[];
}
/** Private, indivisible user quotation, already filtered to the caller's scope. */
export interface Observation {
    readonly id: string;
    readonly key: string;
    readonly at: number;
    readonly value: string;
    readonly kind: 'observation';
    readonly dialogue?: true;
    readonly linkedKeys: readonly string[];
}
export interface MemoryDecision {
    action: MemoryMode | 'clarify' | 'skip';
    reason: string;
    key: string | null;
    value: string | null;
    evidence: Evidence[];
    guidance: string;
    cue?: string;
    grounding?: string;
    kind?: string;
    literalTrigger?: boolean;
    spokenAgreement?: boolean;
    verifiedScene?: boolean;
    tentative?: boolean;
    confidence?: string;
    reply?: string | null;
    items?: MemoryDecision[];
    stillScene?: (read: MemoryRead) => boolean;
}
export interface TopicHint {
    kind: string;
    cue: string;
    sourceIds: string[];
}
export interface EngineOptions {
    /** Encrypted stores must first be provisioned by mindmem-storage. */
    encryption?: {
        mode: 'off' | 'local' | 'pq' | 'vault';
    };
    observationDays?: number;
    observationLimit?: number;
    /** Opt in to keeping standalone quotes for disjoint, verified profile fields. */
    retainIndependentQuotes?: boolean;
}
export interface WriteReceipt {
    stored: number;
    duplicate: boolean;
    keys: string[];
}
export interface ForgetReceipt {
    deleted: number;
    duplicate: boolean;
}
