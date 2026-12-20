export declare const asksEventPurchase: (q: string) => boolean;
export declare function scalingPlan(query: string, lines: readonly [string, string]): {
    op: "multiply";
    left: number;
    right: number;
    unit: string;
    group: string;
    anchors: string[];
} | {
    op: "subtract";
    left: number;
    right: number;
    unit: string;
    anchors: string[];
} | undefined;
