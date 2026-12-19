export declare function labelRoute<Row extends {
    value: string;
    at: number;
}>(text: string, rows: Row[]): "conflict" | {
    answer: string;
    evidence: Row[];
    anchors: string[];
    includeSince: number;
} | {
    answer: string;
    evidence: Row[];
    anchors: string[];
} | undefined;
