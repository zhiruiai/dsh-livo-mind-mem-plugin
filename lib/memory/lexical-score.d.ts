import type { StateRow } from './rows.js';
export declare function terms(text: string): Set<string>;
export declare function overlap(query: Set<string>, label: string, original: string): number;
export declare function relevance(rows: StateRow[], text: string, query: Set<string>): number;
export declare function reportsOrNegatesCue(text: string, rows: StateRow[]): boolean;
