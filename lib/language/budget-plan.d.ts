export declare function budgetPlan(question: string, [cap, total]: readonly [string, string]): {
    op: "subtract";
    left: number;
    right: number;
    unit: string;
    anchors: string[];
} | undefined;
