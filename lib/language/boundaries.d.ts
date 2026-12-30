interface BoundaryState {
    key?: string;
    cue?: string;
    kind?: string;
    value: string;
}
export interface BoundaryFact extends BoundaryState {
    key: string;
    cue: string;
    kind: 'boundary';
    mode: 'explicit';
    quote: string;
    startDate?: string;
}
export declare const credential: RegExp;
export declare function sensitiveBoundaryInput(text: string): boolean;
export declare function parseBoundaries(text: string): BoundaryFact[];
export declare function safeBoundarySource(text: string): string | null;
export declare function safeBoundaryRemainder(text: string): string | null;
export declare function matchBoundary(question: string, safeFact: BoundaryState): boolean;
export declare function supersededByBoundary(sourceText: string, safeFact: BoundaryState): boolean;
export declare function boundaryReply(question: string, safeFact: BoundaryState): string | null;
export declare function premiseGuard(limit: number, excluded: RegExp): (s: string) => boolean;
export {};
