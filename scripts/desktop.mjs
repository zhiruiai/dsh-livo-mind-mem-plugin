// Trusted desktop main process only. One DSH child per signed-in workspace.
import { createInterface } from 'node:readline';
import { isAbsolute } from 'node:path';
import { startVault } from './vault.mjs';

export async function openDesktop(
  { cli, patch, cwd, env = process.env, powerMonitor, signal, imports, node },
  password,
) {
  const events = ['lock-screen', 'suspend', 'shutdown'];
  let child;
  try {
    signal?.throwIfAborted();
    if (
      !Buffer.isBuffer(password) ||
      !password.length ||
      typeof powerMonitor?.on !== 'function' ||
      typeof powerMonitor.off !== 'function'
    )
      throw Error('Desktop memory requires a password buffer and a power monitor');
    if ((node || process.versions.electron) && !isAbsolute(node ?? ''))
      throw Error('Supply an absolute path to a standalone Node runtime');
    child = startVault(
      { cli, patch, cwd, env, imports, node, capture: true, desktop: true },
      password,
    );
  } finally {
    if (Buffer.isBuffer(password)) password.fill(0);
  }
  const replies = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let closing = false,
    closed = false,
    busy = false;
  const stop = () => {
    closed = true;
    if (child.pid && child.exitCode === null && !child.killed) child.kill('SIGKILL');
  };
  const done = new Promise((resolve) =>
    child.once('close', (code) => {
      closed = true;
      for (const event of events) powerMonitor.off(event, stop);
      signal?.removeEventListener('abort', stop);
      resolve(code);
    }),
  );
  for (const event of events) powerMonitor.on(event, stop);
  signal?.addEventListener('abort', stop, { once: true });
  child.once('error', stop);
  child.stdin.on('error', stop);
  child.stderr.resume();
  async function receive() {
    const timeout = setTimeout(stop, 60_000).unref();
    try {
      const next = await replies.next();
      if (!closed && !next.done) return JSON.parse(next.value);
    } catch {
      /* Never include response data in an exception. */
    } finally {
      clearTimeout(timeout);
    }
    stop();
    await done;
    throw Error('Desktop memory closed or unavailable');
  }
  if ((await receive())?.ready !== true) {
    stop();
    await done;
    throw Error('Desktop memory startup failed');
  }
  return {
    setupMs: child.setupMs,
    async command(input) {
      if (closing || closed || busy) throw Error('Desktop memory closed or busy');
      if (typeof input !== 'string' || input.length > 16384 || /[\r\n\0]/.test(input))
        throw Error('Expected a single local memory command');
      busy = true;
      try {
        child.stdin.write(JSON.stringify(input) + '\n');
        const result = await receive();
        if (result?.kind !== 'success' && result?.kind !== 'error') {
          stop();
          throw Error('Invalid desktop memory reply');
        }
        return result;
      } finally {
        busy = false;
      }
    },
    async close() {
      if (!closing && !closed) child.stdin.end();
      closing = true;
      const timeout = setTimeout(stop, 5000).unref();
      try {
        return await done;
      } finally {
        clearTimeout(timeout);
      }
    },
    [Symbol.asyncDispose]() {
      return this.close();
    },
  };
}
