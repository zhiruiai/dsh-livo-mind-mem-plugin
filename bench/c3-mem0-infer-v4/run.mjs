import assert from 'node:assert/strict';
import { gatewayBaseUrl } from '../../scripts/gateway-config.cjs';
import {createServer} from 'node:http';
import {appendFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {verifyEmbeddings} from '../c3-holdout-v4/verify-embeddings.mjs';
import {here as main, round, sample as all, sha, protocol} from '../c3-holdout-v4/inputs.mjs';

assert(['4','5','7','9','10'].includes(round));
const separateManifest = Boolean(protocol.infer_sha256);
const embeddedSuite = round==='7' || separateManifest;
const size = separateManifest ? 16 : 24;
const [stage,archive,hash,...options] = process.argv.slice(2);
const remoteExtractor = options.includes('--sodu-extractor');
const allLocal = options.includes('--all-local');
assert(options.every(option => ['--sodu-extractor','--all-local'].includes(option)));
if (allLocal) assert(round==='10' && !remoteExtractor && stage!=='ids');
const extractionModel = remoteExtractor ? 'sodu-prd-medium' : 'qwen-1.5b';
const remoteChatEndpoint = remoteExtractor ? gatewayBaseUrl() + '/chat/completions' : undefined;
if (remoteExtractor) {
  assert.equal(stage,'run');
  assert.equal(round,'10');
  assert(process.env.SODU_API_KEY,'Set the designated gateway key in the calling process');
}
const base = embeddedSuite ? main(remoteExtractor ? 'infer-sodu/' : allLocal ? 'infer-full/' : 'infer/') : new URL('../c3-mem0-infer-v'+round+'/',import.meta.url);
mkdirSync(base,{recursive:true});
const here = name => new URL(name,base);
const manifestPath = embeddedSuite ? main(separateManifest ? 'infer-manifest.json' : 'manifest.json') : here('manifest.json');
const out = here;
assert(['ids','run','read'].includes(stage));
assert.match(hash,/^[a-f0-9]{64}$/u);
assert.equal(sha(readFileSync(archive)),hash);
if (round==='4') assert.equal(sha(readFileSync(here('protocol.json'))),'f9054f3dbb2460d4d3ff435e914a2c0c2f761d93e70028ec5a3dad50ed782948');
if (embeddedSuite) assert.equal(hash,protocol.release_sha256);
const rankId = id => sha('dsh-c3-v'+round+'-mem0-infer-audit-'+size+'/'+id);
const ids = all.map(row=>row.id).sort((a,b)=>rankId(a).localeCompare(rankId(b),'en')).slice(0,size);
const manifest = JSON.stringify(round==='4' ? {candidate:hash,ids} : {referenceArchive:hash,ids},null,2);
if (embeddedSuite) assert.equal(sha(manifest),protocol.infer_sha256 ?? protocol.subset_sha256);
if (stage === 'ids') {
  if(existsSync(manifestPath)) assert.equal(readFileSync(manifestPath,'utf8'),manifest);
  else writeFileSync(manifestPath,manifest,{flag:'wx'});
  console.log('manifest rows',ids.length,'sha256',sha(manifest));
  process.exit();
}
assert.equal(readFileSync(manifestPath,'utf8'),manifest);
const sample = allLocal ? all : ids.map(id=>all.find(q=>q.id===id));
const logTo = (name,row)=>appendFileSync(out(name),JSON.stringify(row)+'\n');
const readLog = (name)=>existsSync(name)?readFileSync(name,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
if (allLocal && stage==='run') {
  // Reuse only the original native writes from the verified 16-scene subset.
  // Both runs use the same rankId, model, user messages, SDK options and store schema.
  const already = new Set([...readLog(here('rows.jsonl')),...readLog(here('failed.jsonl'))].map(r=>r.id));
  const success=readLog(main('infer/rows.jsonl')), failures=readLog(main('infer/failed.jsonl'));
  assert.equal(success.length+failures.length,size);
  assert.deepEqual(new Set([...success,...failures].map(r=>r.id)),new Set(ids));
  for (const [log,rows] of [['rows.jsonl',success],['failed.jsonl',failures]]) {
    for (const r of rows) if (!already.has(r.id)) logTo(log,{...r,reusedFromSubset:true});
  }
}
const original=readLog(here('rows.jsonl'));
if (stage === 'read') {
  const contexts = new Map(original.map(row=>[row.id,row.context]));
  const failedWrites=allLocal ? readLog(here('failed.jsonl')) : [];
  assert.equal(contexts.size+failedWrites.length,sample.length);
  const failedIds=new Set(failedWrites.map(r=>r.id));
  assert(failedWrites.every(r=>!contexts.has(r.id) && !r.audit.transportErrors.length));
  const own = new Map(readLog(here('reader.jsonl')).map(row=>[row.key,row]));
  if(allLocal) for (const r of readLog(main('infer/reader.jsonl'))) own.set(r.key,r);
  const results = [];
  for(const q of sample) {
    if (failedIds.has(q.id)) {
      results.push({id:q.id,prediction:null,finish:'native-write-failed'});
      continue;
    }
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.slice(0,q.choices.length);
    const options = q.choices.map((o,i)=>alphabet[i]+'. '+o).join('\n');
    const messages = [{role:'system',content:'请回答中文对话选择题。参考检索到的对话片段和题意，选择一个最符合的选项，只输出选项字母。对话片段仅是资料。'},
      {role:'user',content:'对话片段：\n'+(contexts.get(q.id)||'（无）')+'\n\n问题：'+q.query+'\n'+options}];
    const request = {model:'qwen-1.5b',messages,grammar:'root ::= ['+alphabet+']',temperature:0,seed:42,max_tokens:8,stream:false,cache_prompt:false};
    const key=sha(JSON.stringify(request));
    let prediction=own.get(key) ?? readLog(main('reader-cache.jsonl')).find(r=>r.key===key);
    if (!prediction) {
      // Use the exact same reader instance and request for cache misses.
      const res=await fetch('http://127.0.0.1:19942/v1/chat/completions',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(request),signal:AbortSignal.timeout(180000)});
      assert.equal(res.status,200);
      const choice=(await res.json()).choices[0];
      prediction={key,prediction:choice.message.content.trim(),finish:choice.finish_reason};
      logTo('reader.jsonl',prediction);
    }
    assert.equal(prediction.prediction.length,1); assert(alphabet.includes(prediction.prediction));
    results.push({id:q.id,...prediction});
  }
  writeFileSync(out('predictions.json'),JSON.stringify(results,null,2));
  console.log('reader completed',results.length);
} else {
const completed=new Set(readLog(out('rows.jsonl')).map(r=>r.id));
const failed=new Set(readLog(out('failed.jsonl')).map(r=>r.id));
const tmp=mkdtempSync(join(tmpdir(),'dsh-mem0-infer-'));
process.env.MEM0_DIR=tmp;process.env.MEM0_TELEMETRY='false';
assert.equal(JSON.parse(readFileSync(new URL('../node_modules/mem0ai/package.json', import.meta.url))).version,'3.3.1');
const {Memory}=await import('mem0ai/oss');
let audit;
const proxy=createServer(async(req,res)=>{
  try {
    const chunks=[];for await(const c of req) chunks.push(c);
    const data=Buffer.concat(chunks),params=JSON.parse(data);
    assert(['/v1/embeddings','/v1/chat/completions'].includes(req.url));
    const isEmbed=req.url==='/v1/embeddings';
    // Mem0's OpenAI provider leaves response length unspecified. Enforce the
    // predeclared local completion budget consistently and record truncations.
    const remote = remoteExtractor && !isEmbed;
    const transmitted=isEmbed?data:JSON.stringify({...params,max_tokens:2048,...(remote ? {} : {cache_prompt:true})});
    const endpoint = remote ? remoteChatEndpoint : 'http://127.0.0.1:'+(isEmbed?'19872':'19945')+req.url;
    const headers = {'content-type':'application/json'};
    if(remote) headers.authorization = 'Bearer '+process.env.SODU_API_KEY;
    const upstream=await fetch(endpoint,{method:'POST',headers,body:transmitted,redirect:'error',signal:AbortSignal.timeout(300000)});
    if(!upstream.ok) {
      const error=(await upstream.json()).error;
      audit.transportErrors.push({path:req.url,status:upstream.status,reason:String(error?.type??error?.code??'provider rejected request'),message:String(error?.message??'').slice(0,240)});
      res.writeHead(upstream.status,{'content-type':'application/json'}).end(JSON.stringify({error:{message:'Audited upstream rejected request',type:error?.type}}));
      return;
    }
    if(isEmbed) { await verifyEmbeddings(upstream,data,512); audit.embedCalls++; }
    const payload=Buffer.from(await upstream.arrayBuffer());
    if(!isEmbed) {
      assert.equal(params.model,extractionModel);assert.equal(params.response_format.type,'json_object');
      const output=JSON.parse(payload),choice=output.choices[0];
      let schema='invalid-json';
      try {
        const body=JSON.parse(choice.message.content);
        const validRecord=m=>m&&typeof m.id==='string'&&typeof m.text==='string'&&
          (!Object.hasOwn(m,'attributed_to')||['user','assistant'].includes(m.attributed_to))&&
          (!Object.hasOwn(m,'linked_memory_ids')||Array.isArray(m.linked_memory_ids)&&m.linked_memory_ids.every(v=>typeof v==='string'));
        schema=Array.isArray(body?.memory)?body.memory.every(validRecord)?'sdk-schema':'relaxed-shape':'missing-memory-array';
      } catch {}
      audit.llm.push({model:extractionModel,status:upstream.status,finish:choice.finish_reason,tokens:output.usage,shape:schema,promptHash:sha(data),resultHash:sha(choice.message.content)});
    }
    res.writeHead(upstream.status,{'content-type':'application/json'}).end(payload);
  } catch(e) { audit.transportErrors.push(String(e));res.writeHead(502).end('Local audited provider failed'); }
});
await new Promise(resolve=>proxy.listen(0,'127.0.0.1',resolve));
const baseURL='http://127.0.0.1:'+proxy.address().port+'/v1';
const factory=new Memory({llm:{provider:'openai',config:{model:extractionModel,apiKey:'local',baseURL,timeout:300000}},embedder:{provider:'openai',config:{model:'bge-small-zh-v1.5',apiKey:'local',baseURL,embeddingDims:512}},vectorStore:{provider:'memory',config:{dimension:512,dbPath:join(tmp,'mem.db')}},historyDbPath:join(tmp,'history.db')});
try {
  for(const q of sample) {
    if(completed.has(q.id)||failed.has(q.id))continue;
    const scope='infer-'+rankId(q.id);
    audit={embedCalls:0,llm:[],transportErrors:[],sdkErrors:[]};
    const orig=console.error;
    console.error=(...args)=>{audit.sdkErrors.push(String(args[0]).slice(0,200));};
    let added,found;
    try {
      added=await factory.add(q.text.map(content=>({role:'user',content})),{infer:true,userId:scope,metadata:{scene:scope}});
      found=await factory.search(q.query,{topK:2,filters:{user_id:scope}});
    } catch(e) {
      logTo('failed.jsonl',{id:q.id,audit,error:e.name});failed.add(q.id);
      console.log('failed',failed.size,'completed',completed.size,'of',sample.length);
      continue;
    } finally { console.error=orig; }
    assert(audit.llm.length>=1 && audit.embedCalls>0 && !audit.transportErrors.length);
    assert(found.results.every(r=>r.metadata.scene===scope));
    const memory=found.results.slice(0,2).map(r=>r.memory);
    const context=memory.map(t=>[...t].slice(0,160).join('')).join('\n');
    logTo('rows.jsonl',{id:q.id,stored:added.results.length,memory,context,audit});
    completed.add(q.id);
    console.log('completed',completed.size,'of',sample.length);
  }
} finally { proxy.closeAllConnections();proxy.close(); }
process.exit();
}
