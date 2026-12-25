export declare const asksStock: (question: string) => boolean;
export declare function eventCalculation<T extends {
    value: string;
    at: number;
}>(text: string, rows: T[]): {
    evidence: T[];
    includeSince: number;
    answer: string;
    anchors: string[];
    calculation: string;
} | undefined;
