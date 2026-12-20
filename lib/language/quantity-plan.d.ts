export declare function declaresCapacity(line: string): boolean;
export declare const needsFreshCount: (question: string, source: string) => boolean;
export declare const asksQuantityPlan: (q: string) => boolean;
export declare function quantityPlan(q: string, lines: readonly [string, string]): {
    anchors: string[];
    answer: string;
    calculation: string;
} | undefined;
