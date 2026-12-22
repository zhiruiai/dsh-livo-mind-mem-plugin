// Development replay only. No answering model, no new DSH scores.
// node bench/v20/replay.mjs MODEL_DIR [path to an earlier checkout]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const base = pathToFileURL(resolve(process.argv[3] ?? '.', 'lib') + '/');
const load = (file) => import(new URL(file + '.js', base));
const { MemoryEngine } = await load('memory/engine');
const { selectMemory } = await load('retrieval/selection');
const { responseContext } = await load('harness/recall-context');
const { renderMemoryContext } = await load('answer/presentation');
const { history, cases } = JSON.parse(readFileSync(new URL('../v19/dsh/stress.json', import.meta.url)));
const scope = { role: 'helper', subject: 'owner', speaker: 'owner', audience: ['owner'] };
const engine = new MemoryEngine(':memory:');
assert(process.argv[2], 'Give the BGE-small-zh-v1.5 directory with bge.onnx and tokenizer.json');
const service = spawn(process.execPath, [fileURLToPath(new URL('../embeddings.mjs', import.meta.url)), process.argv[2], '0'], {
  windowsHide: true, stdio: ['ignore','pipe','inherit'],
});
try {
  const line = await Promise.race([once(service.stdout,'data'), once(service,'exit')]);
  const port = /BGE ready on (\d+)/.exec(String(line[0]))?.[1];
  assert(port,'BGE did not start');
  const semantic = { model:'bge-small-zh-v1.5', url:'http://127.0.0.1:'+port+'/v1/embeddings' };
  const at=Date.now();
  for(const [i,{id,text}] of history.entries()){
    const row={...scope,id,text,at:at-history.length+i};
    engine.write({...row,captureEpisodes:'conversation',facts:engine.extractFacts(row)});
  }
  assert.equal(engine.listObservations({...scope,at}).length,history.length);
  let both = 0, exact = 0;
  const failures=[];
  const queries=cases.filter(r=>r.category!=='abstention');
  for(const {id,query,gold} of queries){
    const {result,plan,states}=await selectMemory({
      engine,read:{...scope,text:query,at},provider:'local',model:'fixture',semantic,
      mind:true,privateArchive:true,live:true,reasoner:false,
      llm:{async *stream(){throw Error('offline')}},
    });
    const prompt=renderMemoryContext(responseContext(result,plan,new Set(),states,query),query);
    assert([...prompt].length <= 240);
    if(gold.relevantPositions.every(p=>prompt.includes(history[p-1].text))){
      both++;
      if(history.filter(row=>prompt.includes(row.text)).length===2) exact++;
    }else failures.push(id);
  }
  console.log({questions:queries.length,both,exact,failures});
} finally {
  service.kill();
  engine.close();
}
