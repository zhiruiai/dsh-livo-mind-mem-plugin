import type { Agent } from '@deepseek-ai/dsh-agent';

// Only the local headless management driver marks a receiving agent here.
// RPC commands without a dedicated configured principal stay session-local.
export const localCommandAgents = new WeakSet<Agent>();
