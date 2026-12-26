import type { Observation } from '../memory/types.js';
export declare function independentClues(links: string[], a: string, b: string): boolean;
export declare function measures(s: string): Set<string>;
export declare const instant: RegExp;
export declare const interval: RegExp;
type Mentions = (word: string) => Observation[];
export declare function measuredSpan(q: string, labels: string[], uses: Mentions, timed: boolean): {
    evidence: Observation[];
    anchors: string[];
} | undefined;
export declare function relay(q: string, labels: string[], uses: Mentions, timed: boolean): {
    evidence: Observation[];
    anchors: string[];
} | undefined;
export {};
