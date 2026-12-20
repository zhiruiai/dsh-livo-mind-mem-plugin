import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { MemoryEngine } from '../../lib/memory/engine.js';
import { selectMemory } from '../../lib/retrieval/selection.js';

// The default workload keeps deterministic stdout for Fast Anything.
// --size uses a fresh file, a cold read, then paired command and Chinese queries.
const {
  values: { size: scale, stats },
} = parseArgs({
  options: { size: { type: 'string' }, stats: { type: 'boolean' } },
});
const size = Number(scale ?? 400);
assert.ok(Number.isSafeInteger(size) && size >= 400 && size % 20 === 0);
const owner = scale ? 'u' : 'owner';
const scope = { role: 'bench', subject: owner, speaker: owner, audience: [owner] };
const digest = createHash('sha256');
const field = (i) => (i % 2 ? '项目p' : '工位s') + String(i).padStart(scale ? 5 : 4, '0');
const timings = [],
  lookups = [];
const dir = scale && mkdtempSync(join(tmpdir(), 'mind-recall-'));
const db = new MemoryEngine(dir ? join(dir, 'state.sqlite') : ':memory:');
let coldMs;
function percentiles(times) {
  times.sort((a, b) => a - b);
  const ms = (p) => times[Math.ceil(times.length * p) - 1];
  return { p50Ms: ms(0.5), p95Ms: ms(0.95) };
}
try {
  for (let i = 0; i < size; i++) {
    if (i % (size / 20) === 0) {
      const text = '今天参观了科技馆的展览，回来整理了第' + i + '份笔记。';
      const out = db.write({
        ...scope,
        id: 'e' + i,
        text,
        at: i * 2 + 1,
        captureEpisodes: 'conversation',
      });
      assert.ok(out.keys[0].startsWith('episode/'));
    }
    const key = field(i),
      value = '资料库' + (size - i);
    const stored = db.write({
      ...scope,
      id: 'f' + i,
      at: i * 2 + 2,
      text: '我的' + key + '是' + value + '。',
      facts: [{ key, value, cue: key }],
    });
    assert.equal(stored.stored, 1);
  }
  for (let i = scale ? -1 : 0; i < 24; i++) {
    const k = i < 0 ? size - 1 : (i * 79 + 17) % size;
    const key = field(k),
      at = (scale ? size * 3 : 2000) + i;
    if (scale && i >= 0) {
      const start = performance.now();
      const hit = db.recall({ ...scope, text: 'get ' + key, at, selection: { keys: [key] } });
      lookups.push(performance.now() - start);
      assert.equal(hit.value, '资料库' + (size - k));
      digest.update(JSON.stringify(hit));
    }
    const text = i % 4 === 3 ? '我最喜欢哪种咖啡？' : '我的' + key + '是什么？';
    const read = { ...scope, text, at };
    const start = performance.now();
    const { result } = await selectMemory({ engine: db, read, mind: true, reasoner: false });
    const elapsed = performance.now() - start;
    if (i < 0) coldMs = elapsed;
    else timings.push(elapsed);
    if (i % 4 !== 3) assert.equal(result.value, '资料库' + (size - k));
    else assert.equal(result.action, 'skip');
    digest.update(JSON.stringify(result));
  }
  console.log(digest.digest('hex'));
  if (stats || scale) {
    console.log(
      JSON.stringify({
        ...percentiles(timings),
        coldMs,
        get: scale ? percentiles(lookups) : undefined,
        maxRSSKiB: process.resourceUsage().maxRSS,
      }),
    );
  }
} finally {
  db.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
}
