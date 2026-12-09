import type { ModelRoute, TurnPlan } from './types.js';
import type { MemoryState } from '../memory/types.js';
export declare function planTurn({ llm, provider, model, sessionId, signal, text, states, recent, timeoutMs, }: ModelRoute & {
    text: string;
    states?: MemoryState[];
    recent?: string[];
}): Promise<TurnPlan | null>;
