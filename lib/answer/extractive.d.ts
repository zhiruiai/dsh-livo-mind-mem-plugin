import type { ModelRoute } from '../retrieval/types.js';
import type { AnswerContext } from './types.js';
export type Reading = {
    question: string;
    quotes: string[];
    calculation?: boolean;
    result?: string;
};
export declare function prepareReading(question: string, data: AnswerContext, injection: string): Reading | undefined;
export declare function readExtract(reading: Reading, route: ModelRoute): Promise<string | undefined>;
