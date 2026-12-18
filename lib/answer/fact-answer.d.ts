import type { AnswerContext, GroundedCandidate } from './types.js';
export declare function unresolvedChange(source: string): boolean;
export declare function factAnswer(text: string, data: AnswerContext): GroundedCandidate | null;
export declare function matchesOtherObject(asserted: string, candidate: GroundedCandidate): boolean;
