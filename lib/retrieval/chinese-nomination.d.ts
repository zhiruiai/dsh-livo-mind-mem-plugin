import type { MemoryEngine } from '../memory/engine.js';
import type { MemoryState } from '../memory/types.js';
import type { RankedKey, RecallDecision, SemanticConfig, TurnRead } from './types.js';
export declare function currentCorrection(engine: MemoryEngine, read: TurnRead, states: MemoryState[], excludedKeys: ReadonlySet<string>): import("../memory/types.js").MemoryDecision | null;
export declare function sourceForRequest(engine: MemoryEngine, query: TurnRead, semantic: SemanticConfig, signal: AbortSignal | undefined, excludedKeys: ReadonlySet<string>, live: boolean): Promise<RecallDecision | undefined>;
export declare function chineseNomination(text: string, states: MemoryState[], ranked: RankedKey[], config: SemanticConfig): {
    key: string;
    action: string;
} | undefined;
