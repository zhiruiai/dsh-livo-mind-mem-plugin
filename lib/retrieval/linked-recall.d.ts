import type { MemoryEngine } from '../memory/engine.js';
import type { Observation } from '../memory/types.js';
import type { RecallDecision, TurnRead } from './types.js';
export declare function linkedRecall(engine: MemoryEngine, read: TurnRead, omitId?: string): "unavailable" | "conflict" | {
    answer: string;
    evidence: Observation[];
    anchors: string[];
} | {
    evidence: Observation[];
    answer: string;
    calculation: string;
} | undefined;
export declare function verifyLinkedAnswer(engine: MemoryEngine, read: TurnRead, evidence: RecallDecision['evidence'], messageId: string): string | null;
