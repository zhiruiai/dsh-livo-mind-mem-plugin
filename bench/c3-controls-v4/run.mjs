import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { verifyEmbeddings } from '../c3-holdout-v4/verify-embeddings.mjs';

const [arm,archive,digest] = process.argv.slice(2);
assert(['candidate','release','mem0','recent','closed'].includes(arm));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const script = fileURLToPath(import.meta.url);
const dir = dirname(script);
const source = readFileSync(join(dir,'scenarios.json'));
assert.equal(sha(source),'d3ab662b7390ca2e4ec7699bfd1bd27185a9b8b03d1afa2bb104e3e799045f1e');
const sample=JSON.parse(source);
const parent = join(dir,'runs');
mkdirSync(parent,{recursive:true});
let work=process.env.DSH_BLIND_CONTROL_DB;
const phase=process.env.DSH_BLIND_CONTROL_PHASE;
if (!phase) {
  work=mkdtempSync(join(parent,arm+'-'));
  // Separate processes ensure observations, writes and erasures cross real restarts.
  for (const step of ['write','read','erase','after']) {
    execFileSync(process.execPath,[script,...process.argv.slice(2)],{stdio:'inherit',env:{...process.env,DSH_BLIND_CONTROL_DB:work,DSH_BLIND_CONTROL_PHASE:step}});
  }
  const result=step=>JSON.parse(readFileSync(join(work,step+'.json')));
  const rows=[...result('read').rows,...result('after').rows];
  const audit=Object.fromEntries(['write','read','erase','after'].map(s=>[s,result(s).transport]));
  assert.equal(rows.length,48);
  writeFileSync(join(dir,arm+'.json'),JSON.stringify({arm,digest,rows,audit},null,2));
  console.log(arm,rows.length,'controls');
  process.exit(0);
}
assert(['write','read','erase','after'].includes(phase));
assert(dirname(resolve(work))===parent);
const embed = 'http://127.0.0.1:19872/v1';
const model = 'bge-small-zh-v1.5';
const originalFetch = globalThis.fetch;
const transport = {requests:0,errors:0};
globalThis.fetch = async (input,init) => {
  const address = typeof input === 'string' ? input : input.url ?? input.href;
  const monitored = address === embed+'/embeddings';
  if (monitored) transport.requests++;
  try {
    const res = await originalFetch(input,init);
    if (monitored) await verifyEmbeddings(res,init.body,512);
    return res;
  } catch (error) {
    if (monitored) transport.errors++;
    throw error;
  }
};
const check = await fetch(embed+'/embeddings',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model,input:['本地向量维度检查']})});
assert(check.ok);
assert.equal((await check.json()).data[0].embedding.length,512);
let plugin, memory, embedProxy;
if (arm === 'mem0') {
  process.env.MEM0_DIR = work;
  process.env.MEM0_TELEMETRY = 'false';
  assert.equal(JSON.parse(readFileSync(new URL('../node_modules/mem0ai/package.json',import.meta.url))).version,'3.3.1');
  const {Memory} = await import('mem0ai/oss');
  // The SDK may use its own HTTP client. Record actual provider requests at
  // the loopback endpoint rather than relying on a global fetch hook in it.
  embedProxy = createServer(async(req,res) => {
    try {
      assert.equal(req.url,'/v1/embeddings');
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const answer = await fetch(embed+'/embeddings',{method:'POST',headers:{'content-type':'application/json'},body:Buffer.concat(chunks)});
      const payload = Buffer.from(await answer.arrayBuffer());
      assert(answer.ok && JSON.parse(payload).data.every(v=>v.embedding.length===512));
      res.writeHead(200,{'content-type':'application/json'}).end(payload);
    } catch {
      transport.errors++;
      res.writeHead(502).end('Local embedding failed');
    }
  });
  await new Promise(done=>embedProxy.listen(0,'127.0.0.1',done));
  embedProxy.unref();
  const monitored = 'http://127.0.0.1:'+embedProxy.address().port+'/v1';
  memory = new Memory({
    llm:{provider:'openai',config:{model:'qwen-1.5b',apiKey:'local',baseURL:'http://127.0.0.1:19942/v1'}},
    embedder:{provider:'openai',config:{model,apiKey:'local',baseURL:monitored,embeddingDims:512}},
    vectorStore:{provider:'memory',config:{dimension:512,dbPath:join(work,'vector.db')}},
    historyDbPath:join(work,'history.db'),
  });
} else if (arm==='candidate' || arm==='release') {
  assert.equal(sha(readFileSync(archive)),digest);
  if (arm === 'release') assert.equal(digest,'c241417bae01622b4f1ed6f639b3a09aa7a78eaaa8b89734d26e1fc5e1985042');
  execFileSync('tar',['-xf',archive,'-C',work]);
  const load = rel => import(pathToFileURL(join(work,'package','lib',rel+'.js')).href);
  plugin = {...await load('memory/engine'),...await load('retrieval/selection'),...await load('harness/recall-context')};
}
const engine = plugin && new plugin.MemoryEngine(join(work,'dsh.db'));
const rows = [];
const when=Date.UTC(2026,0,1);
const stateFile=join(work,'recent.json');
const recent = arm==='recent' && phase!=='write' ? JSON.parse(readFileSync(stateFile)) : {};
for (const [i,s] of sample.entries()) {
  const subject='subject-'+i;
  const access={subject,speaker:subject,audience:[subject],role:'assistant'};
  if (phase==='write') {
    for (const [j,text] of s.turns.entries()) {
      const id=subject+'/turn-'+j;
      if (engine) {
        const input={...access,id,text,at:when+j};
        const facts=plugin.factsForWrite(engine,input,null), staging=plugin.isConversationSource(text);
        if (facts?.length || staging || (!facts && plugin.isEpisodicStatement(text)))
          engine.write({...input,facts,...(staging && {captureEpisodes:'conversation'})});
      } else if (memory) {
        await memory.add([{role:'user',content:text}],{userId:subject,infer:false,metadata:{id}});
      } else if (arm==='recent') {
        (recent[subject]??=[]).push({id,quote:text});
      }
    }
    continue;
  }
  if (phase==='erase') {
    if (engine) engine.forget({...access,id:subject+'/erase',at:when+10,command:true});
    if (memory) await memory.deleteAll({userId:subject});
    if (arm==='recent') delete recent[subject];
    continue;
  }
  const other=sample[(i+1)%sample.length];
  const probes=phase==='after' ? [['erased',s.query]] :
    [['matched',s.query],['unrelated',s.outside],['wrong_person',other.query]];
  for (const [probe,query] of probes) {
    let evidence=[],decision;
    if (engine) {
      const read={...access,text:query,at:when+(phase==='after'?11:5)};
      const result=await plugin.selectMemory({engine,read,reasoner:false,mind:true,semantic:{model,url:embed+'/embeddings',timeoutMs:30000}});
      decision=result.result?.reason;
      const data=plugin.responseContext(result.result,result.plan,new Set(),result.states,query);
      evidence=data?.evidence ?? (data?.items ?? []).flatMap(item=>item.action==='explicit' ? [{id:item.evidence?.[0]?.id,quote:item.value}] : []);
    } else if (memory) {
      const {results}=await memory.search(query,{topK:2,filters:{user_id:subject}});
      evidence=results.map(r=>({id:r.metadata.id,quote:r.memory}));
    } else if (arm==='recent') {
      evidence=recent[subject]??[];
    }
    const shown=evidence.filter(r=>r.quote).slice(0,2);
    rows.push({i,subject,probe,decision,ids:shown.map(r=>r.id),context:shown.map(r=>[...r.quote].slice(0,160).join('')).join('\n')});
  }
}
if (arm==='recent' && (phase==='write'||phase==='erase')) writeFileSync(stateFile,JSON.stringify(recent));
engine?.close();
embedProxy?.close();
assert.equal(transport.errors,0);
writeFileSync(join(work,phase+'.json'),JSON.stringify({rows,transport}));
