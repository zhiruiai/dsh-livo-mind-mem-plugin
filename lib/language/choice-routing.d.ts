export declare function choiceRoute<T extends {
    value: string;
    at: number;
}>(text: string, rows: T[], unsafe: (s: string) => boolean): "conflict" | {
    answer: string;
    evidence: T[];
    anchors: string[];
    includeSince: number;
} | undefined;
