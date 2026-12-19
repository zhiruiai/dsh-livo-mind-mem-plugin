export declare function durationPlan(query: string, lines: readonly [string, string]): {
    op: "endTime";
    left: number;
    right: number;
    unit: "";
    anchors: string[];
} | undefined;
