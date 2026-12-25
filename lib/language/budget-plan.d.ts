export declare function budgetCategory(question: string): string | undefined;
export declare const asksShare: (q: string) => boolean;
export declare const asksCostSum: (q: string) => boolean;
export declare function budgetPlan(question: string, [cap, total]: readonly [string, string]): {
    answer: string;
    anchors: string[];
    calculation: string;
} | {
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
