type Row = {
    at: number;
    value: string;
};
export declare function explicitFact<T extends Row>(text: string, rows: T[]): "conflict" | {
    answer: string;
    anchors: string[];
    evidence: T[];
    includeSince: number;
} | {
    answer: string;
    evidence: T[];
    anchors: string[];
} | undefined;
export {};
