import type { AnswerContext } from './types.js';
import type { Observation } from '../memory/types.js';
export declare const physicalLength: RegExp;
export declare function unsupportedField(text: string, source: string): string;
export declare function asksPersonalFact(text: string): boolean;
export declare function requestedMissingReply(text: string): string | null;
export declare function unavailableAnswer(text: string, data: AnswerContext | null): {
    field: string;
    matches: (answer: string) => boolean;
} | null;
export declare function unconfirmedPermission(text: string, data: AnswerContext | null): string | null;
export declare function closedMemoryLookup(text: string): boolean;
export declare function missingRecordedSpeaker(text: string, records: readonly Observation[] | null): boolean;
export declare function missingProfileSubject(text: string, records: Observation[] | null): boolean;
export declare function memoryOnlyMissingReply(system: string, question?: string): string | undefined;
