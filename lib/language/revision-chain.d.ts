type Source = {
    at: number;
    value: string;
};
export declare function withdrawnSchedule(text: string, rows: Source[]): boolean;
export declare function withdrawnEvent(field: string, text: string, rows: readonly Source[]): boolean;
export declare function revisionChain<T extends Source>(text: string, rows: T[]): "conflict" | {
    answer: string;
    evidence: T[];
    anchors: string[];
    includeSince: number;
} | undefined;
export {};
