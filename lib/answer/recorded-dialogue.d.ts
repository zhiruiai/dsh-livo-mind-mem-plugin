import type { Observation } from '../memory/types.js';
export type RecordedSource = {
    id: string;
    at: number;
    text: string;
    excerpt?: string;
    sourceForm?: string;
};
export type VisibleUtterance = Pick<Observation, 'id' | 'at' | 'value'>;
export declare function recentFullSources(sources: readonly RecordedSource[], visible: readonly VisibleUtterance[], now: number): {
    last: VisibleUtterance;
    previous: VisibleUtterance;
    older: VisibleUtterance[];
} | null;
export declare function dialogueFollowup(text: string): {
    readonly kind: "entrance";
    readonly name?: undefined;
} | {
    readonly kind: "livelihood";
    readonly name: string;
} | null;
export declare function recordedDialogueAnswer(query: NonNullable<ReturnType<typeof dialogueFollowup>>, sources: readonly RecordedSource[], visible: readonly VisibleUtterance[], now: number): string | null;
