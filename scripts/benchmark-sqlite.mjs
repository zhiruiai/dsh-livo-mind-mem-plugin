// Windows: node scripts/benchmark-sqlite.mjs [blocks] [pairsPerBlock] [coldStarts] [report.json]
// The timed operations use MemoryEngine directly, without DSH or a model.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryEngine } from '../lib/memory/engine.js';

const scope = { role: 'bench', subject: 'u', speaker: 'u', audience: ['u'] };

if (process.argv[2] === 'first-open') {
  const start = performance.now();
  const db = await MemoryEngine.open(process.argv[3], { encryption: { mode: process.argv[4] } });
  const firstOpen = performance.now() - start;
  const hit = db.recall({ ...scope, at: 1, text: 'get 项目1', selection: { keys: ['项目1'] } });
  const firstRead = performance.now() - start;
  db.close();
  assert.equal(hit.value, '资料库1');
  console.log(JSON.stringify({ firstOpen, firstRead }));
  process.exit(0);
}

const blocks = Number(process.argv[2] ?? 100);
const pairs = Number(process.argv[3] ?? 10);
const coldStarts = Number(process.argv[4] ?? Math.min(blocks, 20));
for (const n of [blocks, pairs, coldStarts]) assert(Number.isSafeInteger(n) && n > 0);
const { storageCommand } = await import('../lib/memory/storage.js');
const modes = ['off', 'local', 'pq'];
const warmup = 3;
const samples = {};
const root = await mkdtemp(join(tmpdir(), 'mindmem-sqlite-'));
const file = (mode) => join(root, mode + '.sqlite');
const open = (mode) => MemoryEngine.open(file(mode), { encryption: { mode } });

function summarize(times) {
  times = times.toSorted((a, b) => a - b);
  const ms = (p) => +times[Math.ceil(times.length * p) - 1].toFixed(3);
  return { n: times.length, p50Ms: ms(0.5), p95Ms: ms(0.95), p99Ms: ms(0.99) };
}

// Rotate the starting mode so a fixed mode does not always run first.
async function measure(run) {
  for (let b = 0; b < warmup + blocks; b++) {
    for (let j = 0; j < modes.length; j++) {
      const mode = modes[(b + j) % modes.length];
      await run(mode, b, (name, start) => {
        const elapsed = performance.now() - start;
        if (b >= warmup) (samples[mode + '.' + name] ??= []).push(elapsed);
      });
    }
  }
}

const engines = new Map();
try {
  const identity = join(root, 'recovery');
  await storageCommand(['keygen', identity]);
  await storageCommand(['init', file('pq'), 'pq', identity]);
  await rm(identity);
  await storageCommand(['init', file('local'), 'local']);
  try {
    for (const mode of modes) engines.set(mode, await open(mode));
    await measure((mode, b, record) => {
      const db = engines.get(mode);
      for (let i = 0; i < pairs; i++) {
        const at = b * pairs + i + 1;
        const key = '项目' + at;
        const value = '资料库' + at;
        const write = {
          ...scope,
          id: 'f' + at,
          at,
          text: key + '是' + value,
          facts: [{ key, value }],
        };
        const start = performance.now();
        const receipt = db.write(write);
        record('write', start);
        assert.equal(receipt.stored, 1);
        const query = { ...scope, at, text: 'get ' + key, selection: { keys: [key] } };
        const read = performance.now();
        const hit = db.recall(query);
        record('read', read);
        assert.equal(hit.value, value);
      }
    });
  } finally {
    for (const db of engines.values()) db.close();
  }

  // Same process, warm filesystem. Key creation and initial schema setup are excluded.
  await measure(async (mode, _, record) => {
    const start = performance.now();
    (await open(mode)).close();
    record('openClose', start);
  });
  // Fresh JS process, after common imports. Includes dynamic imports and key unlock.
  for (let i = 0; i < coldStarts; i++) {
    for (let j = 0; j < modes.length; j++) {
      const mode = modes[(i + j) % modes.length];
      const elapsed = execFileSync(
        process.execPath,
        [process.argv[1], 'first-open', file(mode), mode],
        { encoding: 'utf8', windowsHide: true },
      );
      for (const [name, ms] of Object.entries(JSON.parse(elapsed)))
        (samples[mode + '.' + name] ??= []).push(ms);
    }
  }
  const results = Object.fromEntries(Object.entries(samples).map(([k, v]) => [k, summarize(v)]));
  const report = { node: process.version, blocks, pairs, warmup, coldStarts, results };
  console.log(JSON.stringify(report, null, 2));
  if (process.argv[5])
    await writeFile(process.argv[5], JSON.stringify({ ...report, samples }) + '\n', { flag: 'wx' });
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
}
