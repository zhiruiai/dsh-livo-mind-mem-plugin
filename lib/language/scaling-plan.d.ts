export declare function scalingPlan(query: string, lines: readonly [string, string]): {
    op: "multiply";
    left: number;
    right: number;
    unit: string;
    group: string;
    anchors: string[];
} | undefined;
