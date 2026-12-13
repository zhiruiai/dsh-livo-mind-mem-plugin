/** Score each adjacent pair by the conversation vocabulary it covers.
 * Count a word once per turn, so repeating it within a long utterance
 * cannot give that pair extra weight. */
export declare function overviewCoverage(bodies: string[]): number[];
export declare function dialogueFocus(query: string, speakers: string[], bodies: string[], recent: boolean): {
    named: string[];
    referenced: boolean;
    hasTopic: boolean;
    inferred: boolean;
    hits: (body: string) => number;
    missingEntity: boolean;
};
