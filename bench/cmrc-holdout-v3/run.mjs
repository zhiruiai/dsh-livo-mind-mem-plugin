import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { verifyEmbeddings } from '../c3-holdout-v3/verify-embeddings.mjs';

const arm = process.argv[2];
assert(['release','candidate','mem0'].includes(arm));
const dir = process.env.BLIND_EVAL_DIR ? resolve(process.env.BLIND_EVAL_DIR) : dirname(fileURLToPath(import.meta.url));
const output = process.env.BLIND_OUTPUT_DIR ? resolve(process.env.BLIND_OUTPUT_DIR) : dir;
mkdirSync(output,{recursive:true});
const protocol = JSON.parse(readFileSync(join(dir,'protocol.json')));
const dialogueIds = new Set(protocol.importDialogueIds ?? []);
const sha = b => createHash('sha256').update(b).digest('hex');
const inputs = readFileSync(join(dir,'inputs.json'));
assert.equal(sha(inputs), protocol.inputs_sha256);
const scenes = JSON.parse(inputs);
const work = mkdtempSync(join(tmpdir(),'friendsqa-'+arm+'-'));
const chinese = protocol.language === 'zh' || protocol.url.includes('/cmrc2018/');
const endpoint = chinese ? 'http://127.0.0.1:19872/v1' : 'http://127.0.0.1:19939/v1';
const model = chinese ? 'bge-small-zh-v1.5' : 'bge-small-en-v1.5';
const dims = chinese ? 512 : 384;
// Only observe transport of the configured local endpoint. Pass input,
// init, response, and exceptions through with their original semantics.
const nativeFetch=globalThis.fetch;
const transport={requests:0,non2xx:0,fetchErrors:0,bodyErrors:0};
globalThis.fetch=async function(input,init) {
  const target=typeof input==='string' ? input : input instanceof URL ? input.href : input.url;
  if (target!==endpoint+'/embeddings') return nativeFetch(input,init);
  transport.requests++;
  let response;
  try { response=await nativeFetch(input,init); }
  catch(e) {
    transport.fetchErrors++;
    if (protocol.observePassages) console.error(e?.name, e?.cause?.code);
    throw e;
  }
  if (!response.ok) transport.non2xx++;
  try { await verifyEmbeddings(response,init.body,dims); }
  catch (error) { transport.bodyErrors++; throw error; }
  for (const method of ['json','text','arrayBuffer']) {
    const original=response[method].bind(response);
    response[method]=async (...args)=>{
      try { return await original(...args); }
      catch(e) { transport.bodyErrors++; throw e; }
    };
  }
  return response;
};
const health = await fetch(endpoint+'/embeddings',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model,input:['local verifier']})});
assert.equal((await health.json()).data[0].embedding.length,dims);
let product, db, hash;
if (arm==='mem0') {
  process.env.MEM0_DIR = work;
  process.env.MEM0_TELEMETRY = 'false';
  const version = JSON.parse(readFileSync(join(dir,'../node_modules/mem0ai/package.json'))).version;
  assert.equal(version,'3.3.1');
  const { Memory } = await import('mem0ai/oss');
  const {createServer}=await import('node:http');
  const proxy=createServer(async(req,res)=>{
    try{
      assert.equal(req.url,'/v1/embeddings');
      const chunks=[]; for await (const b of req) chunks.push(b);
      const response=await fetch(endpoint+'/embeddings',{method:'POST',headers:{'content-type':'application/json'},body:Buffer.concat(chunks)});
      const bytes=Buffer.from(await response.arrayBuffer());
      assert(response.ok && JSON.parse(bytes).data.every(v=>v.embedding.length===dims));
      res.writeHead(200,{'content-type':'application/json'}).end(bytes);
    }catch{transport.bodyErrors++;res.writeHead(502).end();}
  });
  await new Promise(done=>proxy.listen(0,'127.0.0.1',done));
  proxy.unref();
  const sdkURL='http://127.0.0.1:'+proxy.address().port+'/v1';
  db = new Memory({
    llm:{provider:'openai',config:{model:'unused',apiKey:'local',baseURL:'http://127.0.0.1:9/v1'}},
    embedder:{provider:'openai',config:{model,apiKey:'local',baseURL:sdkURL,embeddingDims:dims}},
    vectorStore:{provider:'memory',config:{dimension:dims,dbPath:join(work,'vectors.db')}},
    historyDbPath:join(work,'history.db'),
  });
  hash = 'mem0ai/oss@'+version;
} else {
  const archive = arm==='release' ? join(dir,'../../dist/dsh-mind-mem-plugin-0.13.0-rc.2.tgz') : resolve(process.argv[3]);
  hash = sha(readFileSync(archive));
  if (arm==='release') assert.equal(hash,'24f8af1d12520493a92f09152b11403b30988edac46c7efc1d99a0e575763b22');
  execFileSync('tar',['-xf',archive,'-C',work]);
  const load = p => import(pathToFileURL(join(work,'package/lib',p)).href);
  product = Object.assign({}, ...await Promise.all(['memory/engine.js','retrieval/selection.js','harness/recall-context.js','retrieval/semantic.js'].map(load)));
}
const rows = [], stats = [];
for (const s of scenes) {
  const scope = {role:'assistant',subject:s.title,speaker:s.title,audience:[s.title]};
  const engine = product ? new product.MemoryEngine(':memory:') : null;
  let stored=0, observationIds;
  const start=Date.UTC(2026,0,1);
  for (const [i,r] of s.records.entries()) {
    if (engine) {
      const input = {...scope,...r,at:start+i};
      if (dialogueIds.has(r.id)) {
        engine.importDialogue(input);
        continue;
      }
      const facts = product.factsForWrite(engine,input,null), chat = product.isConversationSource(r.text);
      if (facts?.length || chat || (!facts && product.isEpisodicStatement(r.text))) {
        engine.write({...input,facts,...(chat && {captureEpisodes:'conversation'})});
      }
    } else {
      const result = await db.add([{role:'user',content:r.text}],{userId:s.title,infer:false,metadata:{source:r.id}});
      stored += result.results.length;
    }
  }
  const at=start+s.records.length+1;
  const semantic={model,url:endpoint+'/embeddings',timeoutMs:30000};
  if (engine) {
    const obs=engine.listObservations({...scope,at,text:''}, ...(protocol.observePassages ? ['passage'] : [])); stored=obs.length;
    observationIds=[...new Set(obs.map(r=>r.id))];
  }
  const known=new Set(s.records.map(r=>r.id));
  for (const q of s.questions) {
    let ids, evidenceText;
    if (engine) {
      const found=await product.selectMemory({engine,read:{...scope,at,text:q.question},reasoner:false,mind:true,semantic});
      const data=product.responseContext(found.result,found.plan,new Set(),found.states,q.question);
      const evidence=data?.evidence ?? (data?.items??[]).filter(v=>v.action==='explicit').flatMap(v=>v.evidence??[]);
      ids=[...new Set(evidence.map(e=>e.id).filter(Boolean))].slice(0,2);
      if (protocol.reader) evidenceText=ids.map(id=>evidence.find(e=>e.id===id)?.quote ?? '');
    } else {
      const result=await db.search(q.question,{topK:2,filters:{user_id:s.title}});
      ids=[...new Set(result.results.map(r=>r.metadata.source))].slice(0,2);
      if (protocol.reader) evidenceText=ids.map(id=>result.results.find(r=>r.metadata.source===id).memory);
    }
    assert(ids.every(id=>known.has(id)));
    if (evidenceText) {
      for (const [i,text] of evidenceText.entries()) {
        assert(text && s.records.find(r=>r.id===ids[i]).text.includes(text),'Expected a verbatim source');
      }
    }
    rows.push({key:q.key,ids,...(evidenceText && {quotes:evidenceText.map(text=>[...text].slice(0,160).join(''))})});
  }
  engine?.close();
  stats.push({scene:s.title,stored,input:s.records.length,...(observationIds && {observationIds})});
  if (stats.length%10===0) console.log(arm,stats.length,'/',scenes.length);
}
assert.equal(rows.length,protocol.questions);
assert(transport.requests>1,'Only the embedding health check was observed');
assert.equal(transport.non2xx+transport.fetchErrors+transport.bodyErrors,0,'Local embedding transport failed: '+JSON.stringify(transport));
writeFileSync(join(output,arm+'.json'),JSON.stringify({arm,hash,inputs:protocol.inputs_sha256,rows,stats,transport}));
console.log(arm,rows.length,hash);
