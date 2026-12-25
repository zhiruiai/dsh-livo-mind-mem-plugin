export declare function readerStep(q: string): string | undefined;
export declare function groupCheck(q: string, lines: string[]): string | undefined;
export declare function exactCalculation(q: string, lines: string[]): {
    anchor: string;
    equation: string;
} | undefined;
export declare function crossReading(q: string, quotes: string[]): string | undefined;
