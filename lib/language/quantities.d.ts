export declare function quantityAnswer<T extends {
    value: string;
    at: number;
}>(text: string, rows: T[]): {
    evidence: T[];
    answer: string;
    calculation: string;
} | undefined;
