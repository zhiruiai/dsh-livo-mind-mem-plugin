import type { MemoryEngine } from '../memory/engine.js';
import type { Observation } from '../memory/types.js';
import type { RecallDecision, TurnRead } from './types.js';
export declare const linkedQuestion: (text: string) => boolean;
export declare function linkedRecall(engine: MemoryEngine, read: TurnRead, omitId?: string, onMiss?: (sources: Observation[]) => void): "unavailable" | "conflict" | {
    answer: string;
    evidence: Observation[];
    anchors?: string[];
    calculation?: string;
    scheduledMonth?: number;
    sameWeek?: boolean;
    includeSince?: number;
} | undefined;
export declare function verifyLinkedAnswer(engine: MemoryEngine, read: TurnRead, evidence: RecallDecision['evidence'], messageId: string): string | null;
