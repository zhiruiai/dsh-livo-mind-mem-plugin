// Loaded only in the isolated benchmark's headless children. Each mode has its own cwd.
import { channel } from 'node:diagnostics_channel';
import { appendFileSync } from 'node:fs';

const phases = {};
if (process.env.MINDMEM_BENCH_DUAL) {
  channel('dsh-mind-mem.unlock').subscribe((event) => {
    if (event === 'sent') phases.sent = performance.now();
    if (event === 'back') phases.back = performance.now();
  });
  channel('dsh-mind-mem.sqlite-open').subscribe((role) => {
    const at = performance.now();
    if (role === 'primary') phases.primaryAt = at;
    if (role === 'vault') phases.vaultAt = at;
    phases.connections = (phases.connections ?? 0) + 1;
  });
}
channel('dsh-mind-mem.operation').subscribe(({ operation, outcome, durationMs }) => {
  if (outcome !== 'ok') return;
  if (operation === 'prepare' || operation === 'primary') phases[operation] = durationMs;
  if (operation === 'primary') phases.primaryEnd = performance.now();
  if (operation === 'prepare') phases.preparedAt = performance.now();
  if (operation !== 'open') return;
  const ready = performance.now();
  const sample = process.env.MINDMEM_BENCH_DUAL
    ? { ...phases, origin: performance.timeOrigin, open: durationMs, preOpen: ready - durationMs, ready }
    : durationMs;
  appendFileSync('opens.jsonl', JSON.stringify(sample) + '\n');
});
// This preload is ordered immediately before the installed vault preload.
if (process.env.MINDMEM_BENCH_DUAL) phases.start = performance.now();
