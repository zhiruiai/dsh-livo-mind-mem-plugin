import type { StateRow } from './rows.js';
export declare function terms(text: string): Set<string>;
export declare function independentId(source: unknown, context: unknown): boolean;
export declare const fieldNames: (key: string) => string[];
declare function labelScore(label: string): (query: Set<string>, text: string) => number;
export declare function episodeVisibility(versions: StateRow[]): (r: StateRow) => boolean;
export declare function viewLexicon(): {
    label: (text: string) => (query: Set<string>, text: string) => number;
    quote: (text: string) => Set<string>;
};
export declare function relevance(text: string, { label, quote }?: {
    label: typeof labelScore;
    quote: typeof terms;
}): (rows: StateRow[]) => number;
export declare function reportsOrNegatesCue(text: string, rows: StateRow[]): boolean;
export {};
