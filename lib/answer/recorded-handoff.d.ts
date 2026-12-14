import type { Observation, Evidence } from '../memory/types.js';
export declare function recordedHandoffAnswer(text: string, evidence: (Evidence & {
    excerpt?: string;
})[], visible: Observation[]): string | null;
