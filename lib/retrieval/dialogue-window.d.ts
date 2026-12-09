import type { Observation } from '../memory/types.js';
import type { SemanticConfig, TurnRead } from './types.js';
/** Find one pair of turns within a single authorized, temporally compact
 * dialogue. A question may provide the antecedent to its neighbour. Both
 * remain verbatim, attributed evidence for the reader, never a profile fact. */
export declare function dialogueWindow({ query, observations, semantic, signal, }: {
    query: TurnRead;
    observations: Observation[];
    semantic: SemanticConfig;
    signal?: AbortSignal;
}): Promise<Observation[]>;
