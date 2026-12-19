export declare function scalingPlan(query: string, lines: readonly [string, string]): {
    op: "multiply";
    left: number;
    right: number;
    unit: string;
    anchors: string[];
} | undefined;
