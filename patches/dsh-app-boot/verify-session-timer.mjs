// Node 26. Run with DSH_CLI_JS set to the test copy's lib/bin.js.
// Optional arguments: [candidate/lib/index.js] [--original] (expect the rc.4 leak).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [candidate] = process.argv.slice(2).filter(x => x !== '--original');
const original = process.argv.includes('--original');
const entry = join(dirname(process.env.DSH_CLI_JS), '../node_modules/@deepseek-ai/dsh-session-persistence-jsonl/lib/index.js');
const target = pathToFileURL(entry).href;
// Keep the actual package context, validation, sequence checking, drain and close.
// Export its private handle for this test and give just this module a deterministic timer queue.
const hooks = registerHooks({
  load(url, context, next) {
    if (url !== target) return next(url, context);
    const source = readFileSync(candidate ?? entry, 'utf8') + `
      export { JsonlSessionHandle as Handle };
      export const timers = new Map();
      function setTimeout(fn, ms) { timers.set(fn, ms); return fn; }
      function clearTimeout(fn) { timers.delete(fn); }
    `;
    return { format: 'module', shortCircuit: true, source };
  },
});
const { Handle, timers } = await import(target).finally(() => hooks.deregister());

for (const mode of ['success', 'retry', 'write+lease failure']) {
  const start = Promise.withResolvers(), resume = Promise.withResolvers();
  const log = [];
  let attempt = 0;
  const storage = {
    async persistBatch(header, batch) {
      if (++attempt === 1) {
        start.resolve();
        await resume.promise;
        if (mode !== 'success') throw Error('write');
      }
      log.push(...batch.map(event => event.seq));
    },
    releaseHandle() { log.push('handle'); },
  };
  const lease = { async release() {
    log.push('lease');
    if (mode === 'write+lease failure') throw Error('lease');
  } };
  const h = new Handle(storage, 'test', {}, 'write', { cursor: 0, materialized: true }, lease);
  h.enqueueLive({ seq: 0 }, assert.fail);
  const flush = h.drainLive();
  await Promise.race([start.promise, flush]);
  h.enqueueLive({ seq: 1 }, assert.fail);
  assert.deepEqual([...timers.values()], [200]);
  resume.resolve();
  if (mode === 'retry') await assert.rejects(flush, /write/);
  const close = h.close();
  assert.equal(h.close(), close);
  if (mode === 'write+lease failure') {
    await assert.rejects(flush, /write/);
    await assert.rejects(close, e => e instanceof AggregateError &&
      e.errors.map(x => x.message).join() === 'write,lease');
    assert.deepEqual(h.buffered.map(e => e.seq), [0, 1]);
    assert.deepEqual(log, ['lease', 'handle']);
    assert.deepEqual([...timers.values()], [200]); // still holds pending data
  } else {
    if (mode === 'success') await flush;
    await close;
    assert.deepEqual(log, [0, 1, 'lease', 'handle']);
    assert.equal(h.buffered.length, 0);
    assert.deepEqual([...timers.values()], original && mode === 'success' ? [200] : []);
  }
  console.log(mode, { log, pendingMs: [...timers.values()] });
  timers.clear();
}
