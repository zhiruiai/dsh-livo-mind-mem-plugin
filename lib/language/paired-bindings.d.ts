type Source = {
    value: string;
    at: number;
};
export declare function pairedBinding<Row extends Source>(text: string, rows: Row[]): {
    answer: string;
    evidence: Row[];
    anchors: string[];
} | 'conflict' | undefined;
export {};
