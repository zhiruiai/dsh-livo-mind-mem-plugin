export declare function changedField<T extends {
    value: string;
    at: number;
}>(text: string, rows: T[]): {
    answer: string;
    evidence: T[];
    anchors: string[];
} | 'conflict' | undefined;
