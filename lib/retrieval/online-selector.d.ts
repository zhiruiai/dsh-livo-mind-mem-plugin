import type { Evidence } from '../memory/types.js';
import type { ModelRoute, TurnPlan } from './types.js';
interface Candidate {
    key: string;
    kind: string;
    mode: string;
    cue?: string;
    value: string;
    sourceIds?: readonly string[];
    evidence?: readonly (Evidence & {
        quote?: string;
    })[];
}
interface Proposal {
    use: TurnPlan['use'];
    keys: string[];
    sourceIds: string[];
    intent: string;
    veto?: 'no_factual_request';
}
interface OnlineRequest extends ModelRoute {
    text?: string;
    recent?: string[];
    candidates?: Candidate[];
    isCurrent?: () => boolean;
    maxSelected?: number;
    allowFact?: boolean;
    behaviorOnly?: boolean;
    singlePass?: boolean;
}
/**
 * candidates and recent messages must already be visible to this role and
 * audience at this cutoff. isCurrent checks that exact scoped revision. No
 * cache, writes, generated evidence, unrestricted instructions or tool calls.
 * null denotes unavailable/invalid, whereas an intentional skip has use=skip.
 */
export declare function selectOnlineEvidence({ llm, provider, model, sessionId, signal, text, recent, candidates, isCurrent, timeoutMs, maxSelected, allowFact, behaviorOnly, singlePass, }?: OnlineRequest): Promise<Proposal | null>;
export {};
