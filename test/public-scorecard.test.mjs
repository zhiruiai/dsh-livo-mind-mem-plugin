import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

test('published RC35 retrieval chart matches the verified public benchmark aggregates', () => {
  const scorecard = new URL('../bench/international-rc35/scorecard.mjs', import.meta.url);
  execFileSync(process.execPath, [fileURLToPath(scorecard)]);
});
