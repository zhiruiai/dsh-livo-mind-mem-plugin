import type { MemoryFact } from './types.js';
export declare function normal(text: string): string;
export declare const aliasGroups: Record<string, string[]>;
export declare function keyFor(field: string): string;
export declare function quotedDialogueSource(text: string): boolean;
export declare function isConversationSource(text: unknown): boolean;
export declare function isConversationStatement(text: unknown): boolean;
export declare function isEpisodicStatement(text: unknown): boolean;
export declare function extractFacts(text: string): MemoryFact[];
