import type { Observation } from '../memory/types.js';
import type { SemanticConfig } from './types.js';
export declare function missingPremises(q: string, rows: Observation[], leads: Observation[], config: SemanticConfig, isCurrent: () => boolean, signal?: AbortSignal): Promise<Observation[] | null>;
export declare function linkedNeighbours(q: string, rows: Observation[], config: SemanticConfig, signal?: AbortSignal, isCurrent?: () => boolean): Promise<{
    evidence: Observation[];
    anchors: string[];
    includeSince: number;
    intent: string;
} | null | undefined>;
