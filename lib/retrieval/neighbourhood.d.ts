import type { Observation } from '../memory/types.js';
export { independentClues } from './evidence-span.js';
export declare function titlePath(q: string, clues: string[], rows: Observation[]): {
    evidence: Observation[];
    anchors: string[];
} | null | undefined;
export declare function pairedAssignments(q: string, clues: string[], rows: Observation[], nominate?: boolean): {
    evidence: Observation[];
    anchors: string[];
} | undefined;
export declare function neighbourhood(q: string, rows: Observation[]): Observation[] | undefined;
export declare function linkedTopic(q: string, clues: string[], rows: Observation[], temporal: boolean): {
    evidence: Observation[];
    anchors: string[];
} | undefined;
