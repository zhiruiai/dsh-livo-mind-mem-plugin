export declare const namedCountingRule: RegExp;
export declare function weeklyCheck(lines: string[]): string | undefined;
export declare function asksBusinessDay(text: string, evidence?: readonly string[]): boolean;
export declare function businessDay<T extends {
    value: string;
    at: number;
}>(text: string, rows: T[]): {
    evidence: T[];
    includeSince: number;
    calculation: string;
    answer: string;
    anchors: string[];
} | {
    evidence: T[];
    includeSince: number;
    calculation: string;
    recurrence: import("./duration-plan.js").Recurrence;
    answer: string;
    anchors: string[];
} | undefined;
