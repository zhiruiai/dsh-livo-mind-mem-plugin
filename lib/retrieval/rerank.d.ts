import type { RankedKey, RerankConfig } from './types.js';
export declare function rerankPassages({ query, rows, config, signal, }: {
    query: string;
    rows: {
        key: string;
        value: string;
    }[];
    config?: RerankConfig;
    signal?: AbortSignal;
}): Promise<RankedKey[] | null>;
