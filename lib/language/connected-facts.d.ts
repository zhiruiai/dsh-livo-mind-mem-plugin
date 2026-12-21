type Source = {
    value: string;
    at: number;
};
export declare function connectedFact<T extends Source>(question: string, sources: T[]): {
    answer: string;
    evidence: T[];
    anchors: string[];
    includeSince: number;
    sameWeek: boolean | undefined;
} | undefined;
export {};
