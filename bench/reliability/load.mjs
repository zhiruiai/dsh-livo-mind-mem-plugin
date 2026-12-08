import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { arch, availableParallelism, cpus, platform, release, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { DatabaseSync } from 'node:sqlite';
import { MemoryEngine } from '../../lib/memory/engine.js';

// Deliberately single-client and local. The independent-process tests measure
// correctness during contention; these samples measure warm latency.
const samples=120, sizes=[100,1000];
const scope={role:'bench',subject:'one-owner',speaker:'one-owner',audience:['one-owner']};
const keyFor=i=>'attr'+i.toString(36).padStart(6,'0');
const record=i=>({...scope,id:'e'+i,at:10_000+i,text:'My '+keyFor(i)+' is value'+i+'.',
  facts:[{key:keyFor(i),value:'value'+i,kind:'fact',mode:'explicit'}]});
function timings(operations,fn,check) {
  const elapsed=[];
  for(const op of operations) {
    const begin=performance.now(),out=fn(op);
    elapsed.push(performance.now()-begin);
    check(out,op);
  }
  const ordered=[...elapsed].sort((a,b)=>a-b);
  const q=p=>Number(ordered[Math.ceil(ordered.length*p)-1].toFixed(3));
  return {n:elapsed.length,p50Ms:q(.50),p95Ms:q(.95),maxMs:q(1),
    samplesMs:elapsed.map(x=>Number(x.toFixed(4)))};
}
function run(count) {
  const dir=mkdtempSync(join(tmpdir(),'mindmem-load-')),file=join(dir,'mem.db');
  const db=new MemoryEngine(file);
  try {
    for(let i=0;i<count;i++) assert.equal(db.write(record(i)).stored,1);
    const reads=Array.from({length:samples},(_,i)=>(i*79+17)%count);
    const recall=i=>db.recall({...scope,at:90_000,text:'What is my '+keyFor(i)+'?'});
    for(const i of reads.slice(0,12)) assert.equal(recall(i).value,'value'+i);
    const startBytes=statSync(file).size;
    const lookup=timings(reads,recall,(out,i)=>assert.equal(out.value,'value'+i));
    const fresh=Array.from({length:samples},(_,i)=>record(count+i));
    const insert=timings(fresh,x=>db.write(x),out=>assert.equal(out.stored,1));
    const replay=timings(fresh,x=>db.write(x),out=>assert.equal(out.duplicate,true));
    const verify=new DatabaseSync(file,{readOnly:true});
    try {
      const rows=verify.prepare('SELECT COUNT(*) AS n FROM mem_states').get().n;
      assert.equal(rows,count+samples);
      return {seededRows:count,finalRows:rows,initialDbBytes:startBytes,finalDbBytes:statSync(file).size,
        journal:verify.prepare('PRAGMA journal_mode').get().journal_mode,
        synchronous:verify.prepare('PRAGMA synchronous').get().synchronous,lookup,insert,replay};
    } finally {verify.close();}
  } finally {db.close();rmSync(dir,{recursive:true,force:true});}
}
const output={collectedAt:new Date().toISOString(),node:process.version,sqlite:process.versions.sqlite,
  platform:platform(),release:release(),arch:arch(),cpu:cpus()[0]?.model,
  availableLogicalCPUs:availableParallelism(),systemMemoryGiB:Number((totalmem()/2**30).toFixed(1)),
  engineSha256:createHash('sha256').update(readFileSync(new URL('../../lib/memory/engine.js',import.meta.url))).digest('hex'),
  scopes:1,concurrentClients:1,readWarmup:12,samplesPerPhase:samples,results:sizes.map(run)};
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(output,null,2)+'\n');
for(const row of output.results) {
  console.log(row.seededRows,row.finalRows,'lookup / write / replay (p50,p95 ms)',
    [row.lookup,row.insert,row.replay].map(v=>[v.p50Ms,v.p95Ms]));
}
