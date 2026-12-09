interface Candidate {
    key: string;
    anchors: number;
    sparseScore: number;
    denseScore: number;
}
export declare function rankChinesePassages<T extends Candidate>(dense: T[], sources: ReadonlyMap<string, {
    value: string;
}>, maxSparse: number): T[] | undefined;
export {};
