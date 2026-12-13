type Turn = {
    speaker: string;
    body: string;
    asks: boolean;
};
/** Resolve an elided question only when its answer has a matching speech
 * act in one complete, identified question-and-answer exchange. Undefined
 * leaves an unrelated question to ordinary retrieval. False is an unresolved
 * reference, e.g. the speaker asked about was not the person who replied. */
export declare function groundedFollowup(query: string, turns: Turn[], recent: boolean): boolean | undefined;
export {};
