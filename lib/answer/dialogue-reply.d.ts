import type { AnswerContext } from './types.js';
/** Report a single complete, authorized line when the user names its speaker. */
export declare function selectedSpeakerQuote(query: string, data: AnswerContext): string | undefined;
/** A fallback for reporting what an identified speaker answered. The caller
 * uses it only after a bare abstention, never to override another answer. */
export declare function quotedDialogueReply(query: string, data: AnswerContext): string | null;
