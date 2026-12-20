export declare function declaresTimedAction(line: string): boolean;
export declare function asksElapsed(q: string): boolean;
export declare const wallTime: (n: number) => string;
type Pair = readonly [string, string];
export declare function elapsedPlan(q: string, lines: Pair): {
    answer: string;
    calculation: string;
    anchors: string[];
} | undefined;
export {};
