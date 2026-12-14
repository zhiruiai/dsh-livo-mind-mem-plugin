interface PhraseBinding {
    quote: string;
    value: string | null;
    missingAssignment?: boolean;
}
/** Only narrow a tentative, already authorized hit. Two conflicting bindings
 * or a qualifier never become a definite answer. Keep every quote literal. */
export declare function focusedConversationFact(question: string, evidence: {
    quote: string;
    sourceForm?: string;
}[]): PhraseBinding | null;
export declare function beforeAmountCondition(question: string): string | null;
/** A before/after fee question needs both the admitted dated correction and
 * an explicit earlier price for that subject. Never infer the original by
 * subtracting components, or recover an erased or unauthorized source. */
export declare function previousConversationAmount<Row extends {
    value: string;
    linkedKeys?: readonly string[];
    at: number;
}>(question: string, condition: string, rows: Row[]): {
    row: Row;
    quote: string;
    value: string;
    key: string;
} | null;
export declare function schedulePeriod<Row extends {
    value: string;
    at: number;
}>(question: string, rows: Row[]): Row | 'conflict' | undefined;
export {};
