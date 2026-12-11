import type { Context } from '@deepseek-ai/cordis';
import type { MemoryEngine } from '../memory/engine.js';
import type { ForgetReceipt } from '../memory/types.js';
interface WriteConfirmation {
    declaration?: string;
    speakerVisible?: () => boolean;
    speakerScope?: (message: {
        source: object;
    }) => boolean;
    text?: string;
    report?: ForgetReceipt;
    signal?: AbortSignal;
    revision?: ReturnType<MemoryEngine['revision']>;
}
export declare function forgetReceipt(report: ForgetReceipt, chinese?: boolean): string | null;
/** The caller confirms only an actual commit of a pure human declaration. */
export declare function installWriteAcknowledgment(ctx: Context, engine: MemoryEngine): (session: {
    id: string;
}, humanId: string, receipt?: WriteConfirmation) => void;
export {};
