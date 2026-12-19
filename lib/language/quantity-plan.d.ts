export declare const asksQuantityPlan: (q: string) => boolean;
export declare function declaresCapacity(line: string): boolean;
export declare function quantityPlan(q: string, lines: readonly [string, string]): {
    answer: string;
    calculation: string;
    anchors: string[];
} | undefined;
