export declare function asksScheduleChange(text: string, evidence?: readonly string[]): boolean;
export declare function scheduleChange<T extends {
    at: number;
    value: string;
}>(text: string, rows: T[], revisesSchedule: (s: string) => boolean): {
    answer: string;
    calculation: string;
    anchors: string[];
    evidence: T[];
    includeSince: number;
    sameWeek: boolean;
} | undefined;
