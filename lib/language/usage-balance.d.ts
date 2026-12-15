type Source = {
    value: string;
    at: number;
};
export declare function integer(token: string): number;
export declare function usageBalance<Row extends Source>(text: string, rows: Row[]): {
    evidence: Row[];
    answer: string;
    calculation: string;
} | undefined;
export {};
