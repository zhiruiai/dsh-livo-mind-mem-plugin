export declare const asksShare: (q: string) => boolean;
export declare function budgetPlan(question: string, [cap, total]: readonly [string, string]): {
    op: "divide";
    left: number;
    right: number;
    unit: string;
    anchors: string[];
} | {
    op: "subtract";
    left: number;
    right: number;
    unit: string;
    anchors: string[];
} | undefined;
