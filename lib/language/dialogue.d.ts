import type { Observation } from '../memory/types.js';
export declare function chineseSpeakerTurn(text: string, quotedConditional?: boolean): {
    speaker: string;
    body: string;
    asks: boolean;
} | undefined;
/** Match only question/reply neighbours in the caller's current private
 * observation view. The question is a search anchor, never answer evidence. */
export declare function chineseDialogueRecall(query: string, ordered: readonly Observation[], directSource?: string): Observation[] | 'withdrawn' | 'ambiguous';
