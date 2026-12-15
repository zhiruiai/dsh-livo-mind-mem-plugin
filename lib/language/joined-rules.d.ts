type Source = {
    at: number;
    value: string;
};
type Proof<Row> = {
    answer: string;
    evidence: Row[];
    anchors: string[];
} | 'conflict' | undefined;
export declare function joinedLookup(text: string): boolean;
export declare function joinedRule<Row extends Source>(text: string, rows: Row[]): Proof<Row>;
export {};
