import type { Agent } from '@deepseek-ai/dsh-agent';
import type { Context } from '@deepseek-ai/cordis';
import type { CommandInvocation, CommandResult } from '@deepseek-ai/dsh-commands';
import { AsyncLocalStorage } from 'node:async_hooks';
export declare const memoryStartup: WeakMap<Context, Promise<void>>;
export declare const privateInputs: WeakMap<Context, (text: string) => boolean>;
export declare const hostRoot: (ctx: Context) => Context;
export interface LocalCommand {
    agent: Agent;
    signal: AbortSignal;
    commandId?: string;
    text?: string;
}
export declare const localCommand: AsyncLocalStorage<LocalCommand>;
export declare function commandHandler(privateCommands: boolean, execute: (input: CommandInvocation, local: boolean) => CommandResult): (input: CommandInvocation) => CommandResult;
