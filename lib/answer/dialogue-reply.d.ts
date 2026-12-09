import type { AnswerContext } from './types.js';
/** A fallback for reporting what an identified speaker answered. The caller
 * uses it only after a bare abstention, never to override another answer. */
export declare function quotedDialogueReply(query: string, data: AnswerContext): string | null;
