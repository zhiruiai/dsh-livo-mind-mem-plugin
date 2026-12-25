import type { MemoryEngine } from '../memory/engine.js';
import type { EvidenceSelector } from './config.js';
import type { MemoryFact, MemoryState } from '../memory/types.js';
import type { ModelRoute, RecallDecision, SemanticConfig, TurnPlan, TurnRead } from './types.js';
interface SelectedMemory {
    result: RecallDecision;
    plan: TurnPlan | null;
    states: MemoryState[];
}
interface SelectionRequest extends ModelRoute {
    engine: MemoryEngine;
    read: TurnRead;
    recent?: string[];
    reasoner?: boolean;
    mind?: boolean;
    evidenceSelector?: EvidenceSelector;
    privateArchive?: boolean;
    semantic?: SemanticConfig;
    excludedKeys?: ReadonlySet<string>;
    suppressHistory?: boolean;
    live?: boolean;
}
export declare function factsForTurn(text: string, plan: TurnPlan | null, direct?: MemoryFact[]): MemoryFact[] | Required<Pick<MemoryFact, "key" | "value" | "mode" | "kind" | "cue" | "quote">>[] | undefined;
export declare function factsForWrite(engine: MemoryEngine, read: TurnRead, plan: TurnPlan | null): MemoryFact[] | Required<Pick<MemoryFact, "key" | "value" | "mode" | "kind" | "cue" | "quote">>[] | undefined;
export declare function selectMemory({ engine, read, llm, provider, model, sessionId, signal, timeoutMs, recent, reasoner, mind, evidenceSelector, privateArchive, semantic, excludedKeys, suppressHistory, live, }: SelectionRequest): Promise<SelectedMemory>;
export {};
