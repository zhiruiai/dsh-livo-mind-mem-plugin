type Source = {
    at: number;
    value: string;
};
export declare function measurement<T extends Source>(text: string, rows: T[]): {
    answer: string;
    calculation: string;
    evidence: T[];
} | undefined;
export {};
