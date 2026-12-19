import type { Context } from '@deepseek-ai/cordis';
import type { Session } from '@deepseek-ai/dsh-session';
import type { installAnswerCheck } from '../answer/answer-check.js';
import { type MemoryEngine } from '../memory/engine.js';
import type { MemoryWrite } from '../memory/types.js';
import type { ModelRoute } from '../retrieval/types.js';
import type { installWriteAcknowledgment } from './write-ack.js';
interface StagedOperation {
    kind: 'write' | 'observe' | 'forget';
    input: Omit<MemoryWrite, 'at'> & {
        key?: string;
    };
    admittedAt?: number;
    signal?: AbortSignal;
    acknowledge?: boolean;
    observationReceipt?: 'speaker' | 'statement';
    speakerScope?: (message: {
        source: object;
    }) => boolean;
    rememberRecent?: boolean;
    boundary?: boolean;
    dialogue?: string;
    modelRoute?: ModelRoute;
}
export declare function createAdmissionQueue(ctx: Context, engine: MemoryEngine, background: AbortSignal, track: ReturnType<typeof installAnswerCheck>, confirmWrite: ReturnType<typeof installWriteAcknowledgment>): {
    begin: (session: Session) => Map<string, StagedOperation>;
    refreshRevision: () => void;
    recentFor: (session: Session) => string[];
    clearRecent: () => void;
};
export {};
