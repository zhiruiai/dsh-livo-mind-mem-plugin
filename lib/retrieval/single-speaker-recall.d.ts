import type { Observation } from '../memory/types.js';
import type { TurnRead } from './types.js';
/** A single original can support a speaker's reported activity or attitude.
 * Require the exact speaker and a statement of the requested kind. */
export declare function singleSpeakerRecall(query: TurnRead, observations: Observation[]): Observation[];
