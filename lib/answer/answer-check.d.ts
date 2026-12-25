import type { Context } from '@deepseek-ai/cordis';
import type { StreamChunk, UserMessage } from '@deepseek-ai/dsh-llm';
import type { MemoryEngine } from '../memory/engine.js';
import type { AnswerContext, GroundedCandidate } from './types.js';
interface AnswerCheck {
    candidate?: GroundedCandidate | null | {
        kind: 'requested_missing_reply';
        answer: string;
    };
    direct?: boolean;
    fallback?: string;
    fallbackWhen?: {
        prefix: RegExp;
        matches: (answer: string) => boolean;
    };
    unavailable?: ReturnType<typeof unavailableAnswer>;
}
import { unavailableAnswer } from './answerability.js';
export declare function recoverMemoryAnswer(answer: string, text: string, data: AnswerContext | null): string;
export declare function directMemoryAnswer(text: string, data: AnswerContext | null): string | null;
export declare function checkStream(stream: AsyncIterable<StreamChunk>, check: AnswerCheck, stillCurrent: () => boolean, extract?: () => Promise<string | undefined>, brief?: string): AsyncGenerator<StreamChunk>;
export declare function replyFromRecord(next: () => AsyncIterable<StreamChunk>, answer: string, valid: () => boolean): AsyncGenerator<StreamChunk>;
export declare function textReply(answer: string | (() => string), usage?: Extract<StreamChunk, {
    type: 'usage';
}>): AsyncGenerator<StreamChunk>;
/** Bind recovery to this precise user input and injected evidence message. */
export declare function installAnswerCheck(ctx: Context, engine: Pick<MemoryEngine, 'revision' | 'externalRevision'>): {
    (session: {
        id: string;
    }, human: Pick<UserMessage, "id" | "content">, injection: Pick<UserMessage, "id"> & Partial<Pick<UserMessage, "content">>, data: AnswerContext, stillVisible?: () => boolean, clearedScope?: (user: UserMessage) => boolean, allowExtract?: boolean): void;
    afterWrite(session: {
        id: string;
    }, id: string, before: string, external: number): boolean | undefined;
};
export {};
