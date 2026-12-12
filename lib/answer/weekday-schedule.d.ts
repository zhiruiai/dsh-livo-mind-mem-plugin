import { type RecordedSource, type VisibleUtterance } from './recorded-dialogue.js';
export declare function weekdayTripQuestion(text: string): {
    day: string;
    service: string;
} | null;
export declare function recordedWeekdayAnswer(query: NonNullable<ReturnType<typeof weekdayTripQuestion>>, sources: readonly RecordedSource[], visible: readonly VisibleUtterance[], now: number): string | null;
