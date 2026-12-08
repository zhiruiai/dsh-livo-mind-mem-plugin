import { readdir,readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir=process.argv[2]??fileURLToPath(new URL('./results/',import.meta.url));
const percentiles=series=>{
  const sorted=[...series].sort((a,b)=>a-b);
  const at=p=>sorted[Math.min(sorted.length-1,Math.ceil(p*sorted.length)-1)];
  return sorted.length? `${at(.5)}/${at(.95)}` : '—';
};
const fraction=(rows,field)=>{
  const scored=rows.filter(row=>typeof row[field]==='boolean');
  return scored.length?`${scored.filter(row=>row[field]).length}/${scored.length}`:'—';
};
const scores=[];
for(const file of (await readdir(dir)).filter(x=>x.endsWith('.json')).sort()){
  const run=JSON.parse(await readFile(resolve(dir,file),'utf8'));
  if(!run.complete) {console.warn('Incomplete:',file);continue;}
  const facts=run.rows.filter(r=>r.group==='fact'),scenes=run.rows.filter(r=>r.group==='scene');
  const unknown=run.rows.filter(r=>r.group==='unknown');
  scores.push({run:file,factEvidence:fraction(facts,'evidenceHit'),sceneEvidence:fraction(scenes,'evidenceHit'),
    factAnswer:fraction(facts,'answerContainsTarget'),sceneAnswer:fraction(scenes,'answerContainsTarget'),
    unknownAnswer:fraction(unknown,'answerContainsTarget'),
    'write p50/p95 ms':percentiles(run.writes.map(r=>r.ms)),
    'lookup p50/p95 ms':percentiles(run.rows.map(r=>r.searchMs)),
    'reader p50/p95 ms':percentiles(run.rows.map(r=>r.readerMs).filter(Number.isFinite))});
}
console.table(scores);
