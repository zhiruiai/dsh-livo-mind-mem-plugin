type Source = {
    at: number;
    value: string;
};
export declare function revisedFact<Row extends Source>(text: string, rows: Row[]): {
    answer: string;
    evidence: Row[];
    anchors: string[];
} | 'conflict' | undefined;
export {};
