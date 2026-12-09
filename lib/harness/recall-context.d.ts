import type { MemoryState } from '../memory/types.js';
import type { RecallDecision, TurnPlan } from '../retrieval/types.js';
import type { UserMessage } from '@deepseek-ai/dsh-llm';
import type { AnswerContext } from '../answer/types.js';
declare module '@deepseek-ai/dsh-llm' {
    interface MessageSourceMap {
        'dsh-mind-mem-plugin': {
            readonly kind: 'dsh-mind-mem-plugin';
            readonly form: 'recall';
        };
    }
}
export declare function contextMessage(data: AnswerContext, userText: string, management: boolean): UserMessage | undefined;
export declare function responseContext(result: RecallDecision, plan: TurnPlan | null, suppressedKeys?: ReadonlySet<string>, plannedStates?: ReadonlyArray<Pick<MemoryState, 'key' | 'value'>>, text?: string): AnswerContext | undefined;
