// Loaded only in the isolated benchmark's headless children. Each mode has its own cwd.
import { channel } from 'node:diagnostics_channel';
import { appendFileSync } from 'node:fs';

channel('dsh-mind-mem.operation').subscribe(({ operation, outcome, durationMs }) => {
  if (operation === 'open' && outcome === 'ok') appendFileSync('opens.jsonl', durationMs + '\n');
});
