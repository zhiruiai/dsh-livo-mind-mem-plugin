// Loaded only in the isolated benchmark's headless children. Each mode has its own cwd.
import { channel } from 'node:diagnostics_channel';
import { appendFileSync } from 'node:fs';

const phases = {};
channel('dsh-mind-mem.operation').subscribe(({ operation, outcome, durationMs }) => {
  if (outcome !== 'ok') return;
  if (operation === 'prepare' || operation === 'primary') phases[operation] = durationMs;
  if (operation === 'prepare') phases.preparedAt = performance.now();
  if (operation !== 'open') return;
  const ready = performance.now();
  const sample = process.env.MINDMEM_BENCH_DUAL
    ? { ...phases, origin: performance.timeOrigin, open: durationMs, preOpen: ready - durationMs, ready }
    : durationMs;
  appendFileSync('opens.jsonl', JSON.stringify(sample) + '\n');
});
