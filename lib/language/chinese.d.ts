export interface ChineseFact {
    key: string;
    value: string;
    cue: string;
    kind: 'fact' | 'preference' | 'commitment';
    mode: 'explicit' | 'adapt';
    quote?: string;
    startDate?: string;
}
export declare function withdrawnPreference(value: string): boolean;
export declare function preferenceScene(text: string, scope: string, cue: string, hasKey?: (key: string) => boolean): boolean;
export declare function extractChinese(text: string, canonical?: (field: string) => string): ChineseFact[];
export declare function contextualReplacement(text: string): {
    old: string;
    value: string;
} | null;
export declare function contentWords(text: string): string[];
export declare function unnamedPerson(span: string, left?: string): boolean;
export declare function requestsVerbatim(text: string): boolean;
export declare function matchesVerbatimField(text: string, key: string): boolean;
export declare function verbatimTopic(text: string): string;
export declare function personalFieldSentence(source: string, key: string, value: string): boolean;
export declare function chineseVersion(text: string): 'first' | 'previous' | 'current';
export declare function offScene(text: string): boolean;
export declare function effectiveMidnight(spec: string, at: number, timeZone?: string): number | null;
export declare function reasoningTask(q: string): "time" | "duration" | "quantity" | "identity" | undefined;
