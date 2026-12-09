import type { Observation } from '../memory/types.js';
/** Match a short, explicitly attributed exchange when the query names the
 * respondent. The preceding question can locate an answer but cannot itself
 * serve as that answer. Ambiguous exchanges retain the usual ranking. */
export declare function englishDialogueReply(query: string, newestFirst: readonly Observation[], canUse: (row: Observation, asContext?: boolean) => boolean): Observation[] | undefined;
