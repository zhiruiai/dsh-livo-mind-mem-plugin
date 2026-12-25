export declare function asksGroupShare(text: string, evidence?: readonly string[]): boolean;
export declare function groupShare<T extends {
    value: string;
    at: number;
}>(text: string, rows: T[]): {
    answer: string;
    calculation: string;
    evidence: T[];
    anchors: string[];
    includeSince: number;
} | undefined;
