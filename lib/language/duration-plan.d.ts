export declare function fitsPeriod(period: string | undefined, hour: number): boolean;
export declare function lengthOf(value: string): number | undefined;
export declare const asksOverlap: (q: string) => boolean;
export declare const asksEndTime: (text: string) => boolean;
export declare const slotClock: (s: string) => number | undefined;
export declare function durationPlan(query: string, lines: readonly [string, string]): {
    op: "overlap";
    left: number;
    right: number;
    unit: "分钟";
    anchors: string[];
} | {
    op: "endTime";
    left: number;
    right: number;
    unit: "";
    anchors: string[];
} | undefined;
