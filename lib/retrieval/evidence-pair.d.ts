export declare const codes: (s: string) => Set<string>;
export declare function sharedClues(anchor: string, question: string): string[];
export declare function separateChange<T extends {
    value: string;
    at: number;
}>(row: T, rows: T[], chain: string[]): boolean;
export declare function distinctLinks(words: string[], sources: string[]): Set<string>;
export declare const corrected: (s: string) => boolean;
export declare function connectedChain(question: string, rows: string[], visible: string[]): boolean;
export declare function coherentGroup(question: string, lines: string[]): boolean;
export declare function attributeSeries<T extends {
    value: string;
    at: number;
}>(q: string, rows: T[]): {
    anchors: string[];
    includeSince: number;
    evidence: T[];
} | null | undefined;
export declare function namedSeries<T extends {
    value: string;
    at: number;
}>(q: string, rows: T[]): {
    key: string;
    evidence: T[];
    anchors: string[];
    includeSince: number | undefined;
} | undefined;
export declare function measurementGroup(question: string, values: string[], pool?: number[]): number[] | undefined;
export declare function anchoredEvent(q: string, values: string[], candidates: number[]): number[] | undefined;
export declare function readingPath(question: string, lines: string[]): {
    score: number;
    order: number[];
    joined: boolean;
    pivots: string[];
} | undefined;
export declare function statement(text: string): boolean;
export declare function delayReport(text: string): boolean;
export declare function linkedSources(question: string, anchors: string[], values: string[], dense?: string[], eligible?: ReadonlySet<string>): string[];
export declare function namesActor(event: string, roster: string, requireCurrent?: boolean): boolean;
export declare function sameEvent(values: string[]): boolean;
export declare function sameBatch(question: string, source: string, other: string): boolean;
export declare function otherOwner(question: string, source: string): boolean;
export declare function otherOccurrence(question: string, source: string): boolean;
export declare function conflictsWithEvent(question: string, source: string): boolean;
export declare function evidencePair(question: string, sources: string[]): number[] | undefined;
export declare function selectSources(question: string, sources: string[], extended: boolean, mode?: 'local' | 'rank', complete?: (question: string, lines: string[]) => string | undefined): number[] | undefined;
