import type { AnswerContext } from './types.js';
export declare function unsupportedField(text: string, source: string): string;
export declare function asksPersonalFact(text: string): boolean;
export declare function requestedMissingReply(text: string): string | null;
export declare function unavailableAnswer(text: string, data: AnswerContext | null): {
    field: string;
    matches: (answer: string) => boolean;
} | null;
export declare function unconfirmedPermission(text: string, data: AnswerContext | null): string | null;
