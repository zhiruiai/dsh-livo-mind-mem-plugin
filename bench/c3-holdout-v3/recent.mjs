// Additional model-free control. Preserve the final two original speaker turns
// in chronology within the same per-user scope and per-source character budget.
import { writeFileSync } from 'node:fs';
import { here, sample } from './inputs.mjs';
const rows = sample.map(q => ({
  id:q.id,
  ids:q.text.map((_,i)=>'turn-'+i).slice(-2),
  context:q.text.slice(-2).map(s=>[...s].slice(0,160).join('')).join('\n'),
}));
writeFileSync(here('recent-ctx.json'),JSON.stringify({arm:'recent',rows},null,2));
