import type { MemoryEngine } from '../memory/engine.js';
import type { EvidenceSelector } from './config.js';
import type { MemoryState, Observation } from '../memory/types.js';
import type { ModelRoute, RankedKey, RecallDecision, SemanticConfig, TurnRead } from './types.js';
interface ActiveRecallOptions extends ModelRoute {
    evidenceSelector?: EvidenceSelector;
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
export declare function remainderHint(q: string, rows: Observation[]): "统一单位。若是同一批，先从总量扣除份数乘以最初每份用量，再扣从余量另取的量。已分出部分的损耗不能重复扣除。只答结果，依据不足答不知道。" | undefined;
export declare function reviewReading(draft: RecallDecision, { engine, read, revision, live, semantic, ...route }: ReadingOptions & ModelRoute): Promise<RecallDecision | null>;
/** Ask the turn model to choose among scoped states and episodes. A null
 * result means that the ordinary store should answer this request instead. */
export declare function activeRecall({ engine, read, llm, provider, model, sessionId, signal, recent, states, denseStates, semantic, excludedKeys, live, revision, timeoutMs, allowFact, scene, fallback, evidenceSelector, }: ActiveRecallOptions): Promise<RecallDecision | null>;
export {};
