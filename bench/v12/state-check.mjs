// Operational checks, excluded from all answer scores. Reopen the SQLite
// database and use a second connection for the concurrent deletion.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryEngine } from '../../lib/memory/engine.js';
import { selectMemory } from '../../lib/retrieval/selection.js';
import { verifyLinkedAnswer } from '../../lib/retrieval/linked-recall.js';

const scope = {role:'guide', speaker:'owner', subject:'owner', audience:['owner']};
const folder = mkdtempSync(join(tmpdir(),'mindmem-revisions-'));
const venues=['桂花园','杏林馆','荷心亭'];
let orders=0;
try {
  for(const first of venues) for(const last of venues) {
    if(first===last) continue;
    const previous=venues.find(v=>v!==first && v!==last);
    const file=join(folder, String(++orders)+'.sqlite');
    const writer=new MemoryEngine(file);
    try {
      const lines=[
        '周末我通常去'+first+'。',
        '工作日我通常去博物馆。',
        '不再去'+first+'了，改去'+previous+'。',
        '工作日我通常去书店。',
        '从'+previous+'换到'+last+'。',
      ];
      lines.forEach((text,i) => writer.write({...scope,id:String(i),at:i+1,text,captureEpisodes:'conversation'}));
      const reader=new MemoryEngine(file);
      try {
        const checks=[];
        for(const [when,expected] of [['最早',first],['上次改之前',previous],['现在',last]]){
          const read={...scope, text:'我周末'+when+'通常去哪里？', at:9};
          const {result}=await selectMemory({engine:reader,read,mind:true,reasoner:false});
          assert.equal(result.reason,'linked_recall');
          assert.deepEqual(result.evidence.map(e=>e.id),['0','2','4']);
          const verify=(overrides={})=>verifyLinkedAnswer(reader,{...read,...overrides},result.evidence,'q');
          assert.equal(verify(),expected);
          assert.equal(verify({audience:['owner','guest']}),null);
          assert.equal(verify({role:'other'}),null);
          assert.equal(verify({speaker:'guest'}),null);
          assert.equal(verify({asOf:4}),null);
          checks.push(verify);
        }
        writer.forget({...scope,id:'gone',at:10});
        for (const verify of checks) assert.equal(verify({at:11}),null);
      } finally {reader.close()}
    } finally {writer.close()}
  }
} finally {rmSync(folder,{recursive:true,force:true})}
console.log({orders,verified:orders*3,invalidated:orders*3});
