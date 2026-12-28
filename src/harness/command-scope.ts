import type { Agent } from '@deepseek-ai/dsh-agent';
import type { Context } from '@deepseek-ai/cordis';

// The headless router can start while the same host is still unlocking SQLite.
export const memoryStartup = new WeakMap<Context, Promise<void>>();

// Only the local headless management driver marks a receiving agent here.
// RPC commands without a dedicated configured principal stay session-local.
export const localCommandAgents = new WeakSet<Agent>();
