import type { Observation } from '../memory/types.js';
export declare function needsCurrentTopic(text: string): boolean;
export declare function currentTopic(text: string, observations: Observation[]): {
    start: {
        id?: string | undefined;
        at: number;
    };
    hasEvidence: boolean;
    initialAnswer: Observation | undefined;
} | undefined;
