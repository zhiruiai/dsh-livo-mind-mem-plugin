import type { MemoryEngine } from '../memory/engine.js';
import type { MemoryState } from '../memory/types.js';
import type { ModelRoute, RankedKey, RecallDecision, SemanticConfig, TurnRead } from './types.js';
interface ActiveRecallOptions extends ModelRoute {
    engine: MemoryEngine;
    read: TurnRead;
    recent?: string[];
    states: MemoryState[];
    denseStates?: RankedKey[];
    semantic?: SemanticConfig;
    excludedKeys: ReadonlySet<string>;
    live: boolean;
    revision: string;
    allowFact?: boolean;
    scene?: boolean;
    fallback?: () => RecallDecision | null;
}
type ReadingOptions = Pick<ActiveRecallOptions, 'engine' | 'read' | 'live' | 'signal' | 'revision' | 'semantic'>;
export declare function localReading(options: ReadingOptions, extended: boolean): {
    direct: boolean;
    resolve: () => RecallDecision | null;
} | undefined;
export declare function archiveReading(options: ReadingOptions, extended: boolean): Promise<{
    direct: boolean;
    resolve: () => RecallDecision | null;
} | undefined>;
/** Ask the turn model to choose among scoped states and episodes. A null
 * result means that the ordinary store should answer this request instead. */
export declare function activeRecall({ engine, read, llm, provider, model, sessionId, signal, recent, states, denseStates, semantic, excludedKeys, live, revision, timeoutMs, allowFact, scene, fallback, }: ActiveRecallOptions): Promise<RecallDecision | null>;
export {};
