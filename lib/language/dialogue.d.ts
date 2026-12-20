import type { Observation } from '../memory/types.js';
export declare function chineseSpeakerTurn(text: string, quotedConditional?: boolean): {
    speaker: string;
    body: string;
    asks: boolean;
} | undefined;
/** Automatic capture needs a stricter label than an explicit quotation.
 * A named virtual assistant may appear in a dated exchange, never as an
 * authenticated host role or as the only participant. */
export declare function transcriptSpeaker(line: string, dated: boolean): string | undefined;
/** A request to explain one particular utterance. Keep an explicit speaker
 * as an argument to be checked against the original label by the caller. */
export declare function utteranceSummary(text: string): {
    speaker?: string;
} | undefined;
export declare function speechReference(query: string): {
    name: string;
    meaning: boolean;
    explicit: boolean;
} | undefined;
/** Resolve a reference to the utterance itself. A question, including a
 * rhetorical one, can be quoted here without treating it as a factual claim. */
export declare function recentSpeechEvidence(ref: {
    name: string;
    meaning: boolean;
}, ordered: Observation[], at: number): Observation[];
/** Match only question/reply neighbours in the caller's current private
 * observation view. The question is a search anchor, never answer evidence. */
export declare function chineseDialogueRecall(query: string, ordered: readonly Observation[], directSource?: string): Observation[] | 'withdrawn' | 'ambiguous';
