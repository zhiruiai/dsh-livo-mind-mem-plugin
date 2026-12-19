interface Source {
    value: string;
    at: number;
    dialogue?: boolean;
}
interface Match {
    key: string;
    denseScore: number;
}
/** Rank eligible Chinese prose. Adjacent evidence may resolve an omitted subject,
 * but it cannot make a row below the caller's semantic floor eligible. */
export declare function rankChineseSources<T extends Match>(query: string, matches: T[], sources: ReadonlyMap<string, Source>): T[] | undefined;
export {};
