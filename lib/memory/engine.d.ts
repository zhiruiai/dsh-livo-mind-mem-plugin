import type { EngineOptions, ForgetReceipt, ForgetRequest, MemoryDecision, MemoryFact, MemoryRead, MemoryState, MemoryWrite, Observation, TopicHint, WriteReceipt } from './types.js';
import type { SemanticConfig } from '../retrieval/config.js';
export type * from './types.js';
export { extractFacts, isConversationSource, isConversationStatement, isEpisodicStatement, keyFor, } from './extraction.js';
export declare const stateOrigin: (state: object) => {
    engine: MemoryEngine;
    revision: string;
    namespace: string;
} | undefined;
export declare const EPISODE_LIMIT = 24;
export declare const EPISODE_TTL_MS: number;
interface SceneCue {
    key: string;
    cue: string;
    value: string;
    kind: 'situation';
}
export declare class MemoryEngine {
    #private;
    static open(path: string, options?: EngineOptions, password?: Buffer): Promise<MemoryEngine>;
    constructor(path: string | Buffer | URL, options?: EngineOptions);
    close(): void;
    clearObservationVectors(): void;
    externalRevision(): number;
    embeddingEpoch(): string;
    revision(): string;
    /** A bulk erasure leaves a scoped cutoff, with no names or past values. */
    clearedForLookup(input: MemoryRead, readOnlyQuestion: (text: string) => boolean): boolean;
    /** Missing speakers require the whole archive. For a scoped lookup,
     * check every occurrence of either anchor, including hidden competitors.
     * Truncated, expired and hidden sources in the checked set still veto. */
    completeLookupSources(input: MemoryRead, scope?: {
        subject: string;
        event?: string;
    } | {
        anchors: string[];
        includeSince?: number;
        reading?: readonly Observation[];
    }, evidence?: readonly Observation[]): Observation[] | null;
    extractFacts(input: MemoryRead & {
        text: string;
    }): MemoryFact[];
    write(input: MemoryWrite): WriteReceipt;
    /** Only import an explicitly supplied private transcript. No personal state is inferred. */
    importDialogue(input: MemoryWrite): WriteReceipt;
    workflow(input: MemoryWrite): {
        kind: "success";
        text: string;
    } | {
        kind: "error";
        text: string;
    };
    forget(input: ForgetRequest): ForgetReceipt;
    boundaryDecision(input: MemoryRead): MemoryDecision | undefined;
    listSceneCues(input: MemoryRead): Readonly<SceneCue>[];
    matchScene(input: MemoryRead, { semantic, signal, excludedKeys, live, }?: {
        semantic?: SemanticConfig;
        signal?: AbortSignal;
        excludedKeys?: ReadonlySet<string>;
        live?: boolean;
    }): Promise<MemoryDecision | null>;
    listStates(input: MemoryRead): Readonly<MemoryState>[];
    listObservations(input: MemoryRead, purpose?: 'personal' | 'passage'): Observation[];
    candidates(input: MemoryRead): Readonly<MemoryState>[];
    topicBatchDue(read: MemoryRead): boolean;
    topicHints(read: MemoryRead): TopicHint[];
    commitTopicBatch({ read, revision, states, }: {
        read: MemoryRead;
        revision: string;
        states: TopicHint[];
    }): boolean;
    recall(input: MemoryRead & {
        text: string;
    }): MemoryDecision;
}
