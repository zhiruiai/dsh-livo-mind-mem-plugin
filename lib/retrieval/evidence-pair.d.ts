export declare function sharedClues(anchor: string, question: string): string[];
export declare function distinctLinks(words: string[], sources: string[]): Set<string>;
export declare function namesActor(event: string, roster: string, requireCurrent?: boolean): boolean;
export declare function sameEvent(values: string[]): boolean;
export declare function sameBatch(question: string, source: string, other: string): boolean;
export declare function otherOccurrence(question: string, source: string): boolean;
export declare function conflictsWithEvent(question: string, source: string): boolean;
export declare function evidencePair(question: string, sources: string[]): number[] | undefined;
export declare function selectSources(question: string, sources: string[], extended: boolean, mode?: 'local' | 'rank'): number[] | undefined;
