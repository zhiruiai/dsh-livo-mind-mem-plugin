export declare function ownerEvidence<T extends {
    at: number;
    value: string;
}>(text: string, rows: T[]): "conflict" | {
    answer: string;
    evidence: T[];
    anchors: string[];
    includeSince: number;
} | undefined;
