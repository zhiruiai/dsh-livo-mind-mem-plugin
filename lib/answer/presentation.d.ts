import type { AnswerContext } from './types.js';
export declare function isChineseTurn(text: string): boolean;
export declare function fitsWholeSources(values: string[]): boolean;
/** Chinese context sent to the reader. A budget counts Unicode code points. */
export declare function renderMemoryContext(data: AnswerContext | null, text: string, budget?: number): string;
