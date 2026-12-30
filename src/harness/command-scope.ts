import type { Agent } from '@deepseek-ai/dsh-agent';
import type { Context } from '@deepseek-ai/cordis';
import type { CommandInvocation, CommandResult } from '@deepseek-ai/dsh-commands';
import { AsyncLocalStorage } from 'node:async_hooks';

// The headless router can start while the same host is still unlocking SQLite.
export const memoryStartup = new WeakMap<Context, Promise<void>>();
export const privateInputs = new WeakMap<Context, (text: string) => boolean>();
// Cordis 4.2 exposes the root by symbol and rejects reads of the old property.
export const hostRoot = (ctx: Context): Context =>
  Reflect.get(ctx, Symbol.for('cordis.root')) ?? ctx.root ?? ctx;

export interface LocalCommand {
  agent: Agent;
  signal: AbortSignal;
  commandId?: string;
  text?: string;
}
export const localCommand = new AsyncLocalStorage<LocalCommand>();

// DSH persists both returned text and thrown messages in command/done. Only
// the originating headless execution may receive its plaintext independently.
export function commandHandler(
  privateCommands: boolean,
  execute: (input: CommandInvocation, local: boolean) => CommandResult,
) {
  return (input: CommandInvocation): CommandResult => {
    const pending = localCommand.getStore();
    const local = !!pending && pending.agent === input.agent && pending.signal === input.signal;
    try {
      const result = execute(input, local);
      if (!local) return result;
      pending.commandId = input.commandId;
      pending.text = result.text;
      return {
        kind: result.kind,
        text: result.kind === 'success' ? 'Private command completed.' : 'Private command failed.',
      };
    } catch (error) {
      if (!local && !privateCommands) throw error;
      return { kind: 'error', text: 'Private command failed.' };
    }
  };
}
