export declare function calculationQuestion(text: string): string;
export declare const exact: (body: string) => RegExp;
export declare function matchRow(rows: string[]): (pattern: string) => RegExpExecArray | undefined;
export declare const numeral = "([\u96F6\u4E00\u4E8C\u4E24\u4E09\u56DB\u4E94\u516D\u4E03\u516B\u4E5D\u5341\u767E\u5343\\d]{1,7})";
export declare function positiveInteger(token: string): number;
