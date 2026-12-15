export declare function aliasAssignment<T extends {
    value: string;
    at: number;
}>(text: string, rows: T[]): {
    answer: string;
    evidence: T[];
} | undefined;
