import type { Observation } from '../memory/types.js';
export declare function independentClues(links: string[], a: string, b: string): boolean;
export declare function neighbourhood(q: string, rows: Observation[]): Observation[] | undefined;
