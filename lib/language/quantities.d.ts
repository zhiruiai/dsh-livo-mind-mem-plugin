export declare function groupBalance(n: string, size: string, part: string, measure: string, one?: boolean): {
    answer: string;
    calculation: string;
} | undefined;
export declare function statedSale<T extends {
    value: string;
    at: number;
}>(q: string, rows: T[]): {
    answer: string;
    anchors: string[];
    evidence: T[];
    includeSince: number;
} | undefined;
declare function sold(q: RegExpExecArray, [a, b]: readonly [string, string]): {
    anchors: string[];
    answer: string;
    calculation: string;
} | undefined;
export declare const sale: readonly [RegExp, typeof sold];
export declare function orderTotal(prices: string[], items: string[], variant?: RegExp): {
    answer: string;
    calculation: string;
} | undefined;
export declare function quantityAnswer<T extends {
    value: string;
    at: number;
}>(text: string, rows: T[]): {
    evidence: T[];
    answer: string;
    calculation: string;
} | undefined;
export {};
