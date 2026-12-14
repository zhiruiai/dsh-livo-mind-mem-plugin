export declare function procedureException<Row extends {
    value: string;
    at: number;
}>(text: string, rows: Row[]): {
    answer: string;
    evidence: Row[];
    anchors: string[];
} | 'conflict' | undefined;
