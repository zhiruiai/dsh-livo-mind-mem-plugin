import type { Observation } from '../memory/types.js';
import type { SemanticConfig } from './types.js';
export declare function retrospectiveSpeaker(text: string): string | undefined;
/** Resolve a question addressed to a particular speaker in a long transcript.
 * Only a topical statement by that speaker may be used as evidence. */
export declare function historicalSpeakerPassage(text: string, observations: Observation[], semantic: SemanticConfig, signal?: AbortSignal): Promise<Observation[]>;
