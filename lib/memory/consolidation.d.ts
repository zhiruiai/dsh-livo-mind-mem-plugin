import type { MemoryEngine } from './engine.js';
import type { MemoryRead, Observation, TopicHint } from './types.js';
type ConsolidatedKind = 'fact' | 'preference' | 'goal';
export interface ConsolidatedState extends TopicHint {
    key: string;
    kind: ConsolidatedKind;
    value: string;
    mode: 'explicit';
    at: number;
}
interface ConsolidationOptions {
    engine: MemoryEngine;
    read: MemoryRead;
    propose?: (args: {
        events: {
            id: string;
            at: number;
            text: string;
        }[];
        signal?: AbortSignal;
    }) => Promise<TopicHint[]>;
    hints?: TopicHint[];
    signal?: AbortSignal;
    maxEvents?: number;
    /** Query-time access to still-current states. The proposal window stays bounded. */
    includeOlderStates?: boolean;
}
export declare function preferenceHistory(read: MemoryRead & {
    text: string;
}, visible: Observation[]): "conflict" | {
    answer: string;
    evidence: Observation[];
} | undefined;
/** Side-effect-free offline update of a single authorized scope. Optional
 * propose({events,signal}) returns literal-topic suggestions, never writes. */
export declare function consolidateEpisodes({ engine, read, propose, hints, signal, maxEvents, includeOlderStates, }: ConsolidationOptions): Promise<{
    revision: string;
    states: ConsolidatedState[];
}>;
/** Re-prove a serialized candidate against live sources and the entire
 * authorized subsequent history. Never trust caller-supplied evidence text. */
export declare function resolveConsolidatedState({ engine, read, state, }: {
    engine: MemoryEngine;
    read: MemoryRead;
    state: ConsolidatedState;
}): {
    evidence: {
        id: string;
        text: string;
        at: number;
        kind: string;
    }[];
    support: {
        id: string;
        text: string;
        at: number;
        kind: string;
    }[];
    key: string;
    kind: ConsolidatedKind;
    value: string;
    mode: "explicit";
    at: number;
    cue: string;
    sourceIds: string[];
} | null;
export {};
