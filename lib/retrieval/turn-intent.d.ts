export declare function asksAboutHistory(text: string): boolean;
export declare const zhQuestion: RegExp;
export declare const zhOptOut: RegExp;
export declare function expectedAnswer(text: string): RegExp | null;
export declare function externalAction(text: string): boolean;
export declare function declinesHistory(text: string): boolean;
export declare function wantsSource(text: string): boolean;
export declare function asksForHelp(text: string): boolean;
export declare function compoundField(question: string, key: string): false | "other" | "match";
