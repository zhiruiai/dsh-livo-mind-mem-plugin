import type { Observation } from '../memory/types.js';
export declare function independentClues(links: string[], a: string, b: string): boolean;
export declare function pairedAssignments(q: string, clues: string[], rows: Observation[], nominate?: boolean): {
    evidence: Observation[];
    anchors: string[];
} | undefined;
export declare function neighbourhood(q: string, rows: Observation[]): Observation[] | undefined;
export declare function linkedTopic(q: string, clues: string[], rows: Observation[], temporal: boolean): {
    evidence: Observation[];
    anchors: string[];
} | undefined;
