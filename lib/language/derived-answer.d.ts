type Source = {
    at: number;
    value: string;
};
export declare function requiresPlan(text: string, evidence?: readonly string[]): boolean;
export declare function declaresPlanInput(text: string): boolean;
export declare function calculateEvidence<T extends Source>(text: string, rows: T[]): {
    evidence: T[];
    answer: string;
    calculation: string;
} | undefined;
export {};
