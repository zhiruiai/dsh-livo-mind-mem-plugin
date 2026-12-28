import type { Agent } from '@deepseek-ai/dsh-agent';
import type { Context } from '@deepseek-ai/cordis';
export declare const memoryStartup: WeakMap<Context, Promise<void>>;
export declare const localCommandAgents: WeakSet<Agent>;
