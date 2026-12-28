// The headless router can start while the same host is still unlocking SQLite.
export const memoryStartup = new WeakMap();
// Only the local headless management driver marks a receiving agent here.
// RPC commands without a dedicated configured principal stay session-local.
export const localCommandAgents = new WeakSet();
