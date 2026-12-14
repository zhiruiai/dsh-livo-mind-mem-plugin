import type { Observation } from '../memory/types.js';
interface Lookup {
    question: string;
    circumstances: Set<string>;
    clauses: string[];
}
export declare function conditionalLookup(text: string): Lookup | undefined;
export declare function matchingProcedure(lookup: Lookup, rows: Observation[]): "conflict" | Observation | undefined;
export {};
