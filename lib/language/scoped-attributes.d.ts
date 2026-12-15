export declare function scopedAttribute<T extends {
    value: string;
}>(text: string, rows: T[]): {
    answer: string;
    evidence: T[];
    anchors: string[];
} | undefined;
