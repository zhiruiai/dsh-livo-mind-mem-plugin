type Source = {
    value: string;
    at: number;
};
type Setting<Row> = {
    answer: string;
    evidence: Row[];
    anchors: string[];
} | 'conflict' | undefined;
export declare function reminderLookup(text: string): RegExpExecArray | null | undefined;
export declare function currentSetting<Row extends Source>(text: string, rows: Row[]): Setting<Row>;
export {};
