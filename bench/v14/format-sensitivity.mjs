// Secondary analysis only. Use the identical presentation helper on all three
// sets of saved final answers. The official first-answer counts never change.
// Run from commit containing the v14 report to use the frozen RC9 formatter.
import { readFileSync } from 'node:fs';
import { score } from './dsh/diagnostic.mjs';
import { finalResult } from '../../lib/answer/final-result.js';

for (const round of ['dsh', 'confirmation']) {
  const { cases } = JSON.parse(
    readFileSync(new URL('./' + round + '/primary.json', import.meta.url)),
  );
  for (const arm of ['raw', 'infer', 'candidate']) {
    const changed = [];
    let correct = 0,
      known = 0;
    for (const row of cases) {
      const before = row[arm].answer;
      // Ignore production routing, visibility and stream gates for all arms.
      // No reference answer enters the formatting step.
      const after = finalResult(row.query, before) ?? before;
      const ok = score(row, after).exact;
      if (before !== after) changed.push([row.id, row[arm].ok, ok]);
      if (ok) {
        correct++;
        if (row.category !== 'abstention') known++;
      }
    }
    console.log(round, arm, JSON.stringify({ correct, known, changed }));
  }
}
