import type { RankedKey } from './types.js';
export declare function englishTerms(text: string): string[];
export declare function rankEnglishSources(rows: {
    key: string;
    value: string;
    at: number;
}[], text: string, dense: RankedKey[] | null, floor: number): {
    key: string;
    at: number;
    score: number;
    support: number;
    sparse: number;
    denseScore: number | undefined;
    matchedTerms: string[];
    adjacent: number;
    assertion: number;
}[];
