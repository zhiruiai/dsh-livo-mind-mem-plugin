export declare function fitsPeriod(period: string | undefined, hour: number): boolean;
export declare function lengthOf(value: string): number | undefined;
export declare const asksDurationSum: (q: string) => boolean;
export declare const asksOverlap: (q: string) => boolean;
export declare const asksEndTime: (text: string) => boolean;
export declare function asksStartTime(text: string): boolean;
export declare const slotClock: (s: string) => number | undefined;
export interface Recurrence {
    source: 0 | 1;
    year?: number;
    month: number;
    day: number;
    days: number;
}
export declare function calendarAnswer(date: string, days: number, anchors: string[], source?: 0 | 1): {
    answer: string;
    anchors: string[];
    calculation: string;
} | {
    recurrence: Recurrence;
    answer: string;
    anchors: string[];
    calculation: string;
} | undefined;
export declare function asksCalendarPlan(q: string, evidence?: readonly string[]): boolean;
export declare function durationPlan(query: string, lines: readonly [string, string]): {
    op: "durationSum";
    left: number;
    right: number;
    unit: string;
    anchors: string[];
} | {
    op: "overlap";
    left: number;
    right: number;
    unit: "分钟";
    anchors: string[];
} | {
    answer: string;
    anchors: string[];
    calculation: string;
} | {
    op: "endTime" | "startTime";
    left: number;
    right: number;
    unit: "";
    anchors: string[];
} | {
    op: "elapsed";
    left: number;
    right: number;
    unit: string;
    anchors: string[];
} | undefined;
type TimedNote = {
    value: string;
    at: number;
};
export declare function isClassTimeChange(text: string): boolean;
export declare function revisedEnd<T extends TimedNote>(query: string, rows: T[]): {
    base: number;
    delta: number;
    evidence: T[];
    op: "endTime" | "startTime";
    left: number;
    right: number;
    unit: "";
    anchors: string[];
} | undefined;
export {};
