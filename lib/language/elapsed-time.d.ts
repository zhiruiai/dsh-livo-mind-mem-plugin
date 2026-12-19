export declare function declaresTimedAction(line: string): boolean;
export declare function asksElapsed(q: string): boolean;
export declare const wallTime: (n: number) => string;
export declare function elapsedPlan(q: string, lines: readonly [string, string]): {
    answer: string;
    calculation: string;
    anchors: string[];
} | undefined;
