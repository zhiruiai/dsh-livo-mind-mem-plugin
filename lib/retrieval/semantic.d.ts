import type { MemoryEngine } from '../memory/engine.js';
import type { RankedKey, SemanticConfig } from './types.js';
interface EmbeddingInput {
    id?: string;
    dialogue?: boolean;
    key: string;
    value: string;
    kind: string;
    cue?: string;
    mode?: string;
}
interface CacheScope {
    engine: MemoryEngine;
    revision: string;
    role: string;
    subject: string;
    audience: readonly string[];
}
export declare const dialogueQuoteLimit = 2;
/**
 * Rank one bounded snapshot from MemoryEngine.listStates. Each state object
 * carries an out-of-band origin. Refuse mixed scopes, stale snapshots and
 * unmarked inputs before sending any state to the configured provider.
 */
export declare function rankStates({ states, dialogueQuotes, connect, isCurrent, text, config, signal, cacheScope, }: {
    states: EmbeddingInput[];
    dialogueQuotes?: ReadonlyMap<string, string>;
    /** Optional time-sensitive visibility guard, including index cache misses. */
    isCurrent?: () => boolean;
    /** Synchronous, internal scoring of pairs from this authorized batch only. */
    connect?: (ranked: RankedKey[], similarity: (left: string, right: string) => number) => void;
    text: string;
    config?: SemanticConfig;
    signal?: AbortSignal;
    cacheScope?: CacheScope;
}): Promise<RankedKey[] | null>;
/** A fallback for a missing reasoner, with tunable abstention gates. */
export declare function pickSemantic(ranked: RankedKey[] | null, config?: SemanticConfig): {
    keys: string[];
    source: string;
} | null;
/** Interleave lexical/recency and semantic nominees while retaining tie rows. */
export declare function mergeCandidates<T extends {
    key: string;
}>(states: T[], ranked: RankedKey[] | null, limit?: number): T[];
export {};
