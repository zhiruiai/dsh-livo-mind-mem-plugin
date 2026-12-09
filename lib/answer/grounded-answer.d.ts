import type { AnswerContext, Evidence, GroundedCandidate } from './types.js';
export declare function attributableExcerpt(text: string, evidence?: Evidence[]): (Evidence & {
    quote: string;
}) | null;
export declare function groundedAnswerCandidate(text: string, data: AnswerContext | null): GroundedCandidate | null;
export declare function applyGroundedCandidate(answer: string, candidate: GroundedCandidate | null): string;
export declare function recoverGroundedAnswer(answer: string, text: string, data: AnswerContext | null): string;
