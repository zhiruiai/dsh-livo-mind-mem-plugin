type Source = {
    value: string;
    at: number;
};
type Match<Row> = {
    answer: string;
    evidence: Row[];
    anchors: string[];
    sameWeek?: boolean;
    includeSince?: number;
};
export declare function roleAssignment<Row extends Source>(text: string, rows: Row[]): Match<Row> | 'conflict' | undefined;
export {};
