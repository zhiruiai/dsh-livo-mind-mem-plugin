import type { Observation } from '../memory/types.js';
export declare function weekdayTripQuestion(text: string): {
    day: string;
    service: string;
} | null;
type Source = {
    id: string;
    at: number;
    text: string;
    excerpt?: string;
    sourceForm?: string;
};
type Visible = Pick<Observation, 'id' | 'at' | 'value'>;
export declare function recordedWeekdayAnswer(query: NonNullable<ReturnType<typeof weekdayTripQuestion>>, sources: readonly Source[], visible: readonly Visible[], now: number): string | null;
export {};
