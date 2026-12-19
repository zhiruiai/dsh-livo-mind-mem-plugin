export declare function eventCalculation<T extends {
    value: string;
    at: number;
}>(text: string, rows: T[]): {
    evidence: T[];
    anchors: string[];
    includeSince: number;
    answer: string;
    calculation: string;
} | undefined;
