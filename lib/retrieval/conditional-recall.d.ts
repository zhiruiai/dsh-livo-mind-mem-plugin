import type { Observation } from '../memory/types.js';
interface Lookup {
    question: string;
    circumstances: Set<string>;
}
export declare function conditionalLookup(text: string): Lookup | undefined;
export declare function matchingProcedure(lookup: Lookup, rows: Observation[]): Observation | "conflict" | undefined;
export {};
