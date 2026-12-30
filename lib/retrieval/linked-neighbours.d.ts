import type { Evidence, Observation } from '../memory/types.js';
import type { SemanticConfig } from './types.js';
export declare function identifierReading(q: string, rows: Observation[]): {
    evidence: Observation[];
    anchors: string[];
    includeSince: number;
    intent: string;
} | null | undefined;
export declare function pairedReading(q: string, rows: Observation[]): {
    evidence: Observation[];
    anchors: string[];
    includeSince: number;
    intent: string;
} | null | undefined;
export declare function semanticReading(q: string, rows: Observation[], config: SemanticConfig, isCurrent: () => boolean, signal?: AbortSignal): Promise<{
    evidence: Observation[];
    anchors: string[];
    includeSince: number;
    intent: string;
} | null | undefined>;
export declare function archiveNeighbours(q: string, rows: Observation[], selected: Evidence[], config: SemanticConfig, isCurrent: () => boolean, signal?: AbortSignal): Promise<{
    evidence: Observation[];
    anchors: string[];
    includeSince: number;
    intent: string;
} | null | undefined>;
export declare function completeReading(q: string, rows: Observation[], selected: Evidence[], config: SemanticConfig, isCurrent: () => boolean, signal?: AbortSignal): Promise<{
    evidence: Observation[];
    anchors: string[];
    includeSince: number;
    intent: string;
} | null | undefined>;
export declare function missingPremises(q: string, rows: Observation[], leads: Observation[], config: SemanticConfig, isCurrent: () => boolean, signal?: AbortSignal): Promise<Observation[] | null>;
export declare function linkedNeighbours(q: string, rows: Observation[], config: SemanticConfig, signal?: AbortSignal, isCurrent?: () => boolean): Promise<{
    evidence: Observation[];
    anchors: string[];
    includeSince: number;
    intent: string;
} | null | undefined>;
