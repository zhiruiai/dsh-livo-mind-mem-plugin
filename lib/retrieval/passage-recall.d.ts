import type { MemoryEngine } from '../memory/engine.js';
import type { Observation } from '../memory/types.js';
import type { SemanticConfig, TurnRead } from './types.js';
interface PassageRequest {
    expand?: boolean;
    engine: MemoryEngine;
    read: TurnRead;
    semantic?: SemanticConfig;
    signal?: AbortSignal;
    excludedKeys?: ReadonlySet<string>;
    live?: boolean;
    revision?: string;
}
export declare function factualQuestion(text: string, dialogueQuestion?: boolean): boolean;
/** At most two ranked passages, plus up to two linked private originals.
 * The caller may show them only as tentative evidence. Empty means abstain.
 * 'text' is the original, 'quote' an exact contiguous extract. No source
 * identifiers or objects supplied by the caller can inject documents.
 */
export declare function rankPassages(request: PassageRequest): Promise<{
    key: any;
    id: any;
    at: any;
    text: any;
    quote: any;
    kind: string;
    relatedCalendarDay: string;
}[] | {
    key: string;
    id: string;
    at: number;
    text: string;
    quote: string;
    kind: string;
}[]>;
export declare function completePassages(text: string, anchors: string[], visible: Observation[], dense?: string[]): Observation[];
export declare function followSubject(text: string, field: string | null, source: {
    id?: string;
    text: string;
}, load: () => Observation[]): Observation[] | undefined;
export declare function passageCollection(request: PassageRequest): (() => ReturnType<typeof rankPassages>) | undefined;
export {};
