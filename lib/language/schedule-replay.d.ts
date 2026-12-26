export declare function datedSchedule<T extends {
    at: number;
    value: string;
}>(q: string, rows: T[], blocked: (s: string) => boolean): {
    anchors: string[];
    includeSince: number;
    evidence: T[];
    answer: string;
    calculation: string;
} | undefined;
export declare function hasScheduleUpdates(q: string, lines: string[]): boolean;
export declare function scheduleHint(q: string, lines: string[]): string | undefined;
