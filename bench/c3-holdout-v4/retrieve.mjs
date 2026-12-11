import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { sample,sha,here,protocol } from './inputs.mjs';
import { verifyEmbeddings } from './verify-embeddings.mjs';

const [arm,archive,digest] = process.argv.slice(2);
assert(['candidate','release','mem0'].includes(arm));
const work = mkdtempSync(join(tmpdir(),'dsh-c3-'+arm+'-'));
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
} else {
  assert.equal(sha(readFileSync(archive)),digest);
  if (arm === 'release') assert.equal(digest,protocol.release_sha256 ?? 'c241417bae01622b4f1ed6f639b3a09aa7a78eaaa8b89734d26e1fc5e1985042');
  execFileSync('tar',['-xf',archive,'-C',work]);
  const load = rel => import(pathToFileURL(join(work,'package','lib',rel+'.js')).href);
  plugin = {...await load('memory/engine'),...await load('retrieval/selection'),...await load('harness/recall-context')};
}
const rows = [];
for (const [index,q] of sample.entries()) {
  const subject = 'c3-scene-'+index;
  const scope = {subject,speaker:subject,audience:[subject],role:'assistant'};
  const engine = plugin && new plugin.MemoryEngine(':memory:');
  const when = Date.UTC(2026,0,1);
  let stored = 0, decision;
  for (const [i,text] of q.text.entries()) {
    const id = 'turn-'+i;
    if (engine) {
      const input = {...scope,id,text,at:when+i};
      const facts = plugin.factsForWrite(engine,input,null);
      const accepted = plugin.isConversationSource(text);
      if (facts?.length || accepted || (!facts && plugin.isEpisodicStatement(text))) {
        engine.write({...input,facts,...(accepted && {captureEpisodes:'conversation'})});
      }
    } else {
      const added = await memory.add([{role:'user',content:text}],{userId:subject,infer:false,metadata:{scene:subject,id}});
      stored += added.results.length;
    }
  }
  let evidence;
  if (engine) {
    const read = {...scope,at:when+q.text.length+1,text:q.query};
    stored = engine.listObservations({...read,text:''}).length;
    const result = await plugin.selectMemory({engine,read,reasoner:false,mind:true,semantic:{model,url:embed+'/embeddings',timeoutMs:30000}});
    decision = result.result?.reason;
    const data = plugin.responseContext(result.result,result.plan,new Set(),result.states,q.query);
    evidence = (data?.evidence ?? (data?.items ?? []).flatMap(item => item.action === 'explicit' ? [{id:item.evidence?.[0]?.id,quote:item.value}] : []));
    engine.close();
  } else {
    const {results} = await memory.search(q.query,{topK:2,filters:{user_id:subject}});
    assert(results.every(r=>r.metadata.scene===subject));
    evidence = results.map(r=>({id:r.metadata.id,quote:r.memory}));
  }
  const shown = evidence.filter(r=>r.quote).slice(0,2);
  rows.push({id:q.id,ids:shown.map(r=>r.id),context:shown.map(r=>[...r.quote].slice(0,160).join('')).join('\n'),stored,input_count:q.text.length,decision});
}
assert.equal(rows.length,sample.length);
assert.equal(transport.errors,0);
assert(transport.requests>1);
embedProxy?.close();
const dest = process.env.C3_AUDIT_DIR;
if (dest) mkdirSync(dest,{recursive:true});
writeFileSync(dest ? join(dest,arm+'-ctx.json') : here(arm+'-ctx.json'),JSON.stringify({arm,digest,rows,transport},null,2));
console.log(arm,rows.length,'questions;',rows.filter(r=>r.context).length,'with evidence');
