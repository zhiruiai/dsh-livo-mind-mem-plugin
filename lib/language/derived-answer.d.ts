type Source = {
    at: number;
    value: string;
};
export declare function calculateEvidence<T extends Source>(text: string, rows: T[]): {
    evidence: T[];
    answer: string;
    calculation: string;
} | undefined;
export {};
