import type { Evidence, Observation } from '../memory/types.js';
export declare function recordedPeriodAnswer(text: string, evidence: (Evidence & {
    excerpt?: string;
})[], visible: Observation[]): string | null;
