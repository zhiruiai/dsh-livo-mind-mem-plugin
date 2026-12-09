import type { Observation } from '../memory/types.js';
/** Locate a whole exchange in the newest-first, authorized observation view.
 * A vague reference may use a compact standalone dialogue. In a mixed history
 * require a unique topic match before allowing the pair selector to see it. */
export declare function locateDialogueHistory(query: string, observations: Observation[]): Observation[];
