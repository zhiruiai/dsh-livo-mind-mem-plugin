import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {appendFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {verifyEmbeddings} from '../c3-holdout-v3/verify-embeddings.mjs';

const here = name => new URL(name,import.meta.url);
const main = name => new URL('../c3-holdout-v3/'+name,import.meta.url);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const [stage,archive,hash] = process.argv.slice(2);
const repair=process.env.C3_MEM0_REPAIR_16K==='1';
if(repair) mkdirSync(here('repair16k/'),{recursive:true});
const out = name => here((repair?'repair16k/':'')+name);
assert(['ids','run','read'].includes(stage));
assert.match(hash,/^[a-f0-9]{64}$/u);
assert.equal(sha(readFileSync(archive)),hash);
assert.equal(sha(readFileSync(here('protocol.json'))),'a55a4fb39d0089abdc549af798783763d9655aef957bc26fe5fbb95d0f25f7e6');
const blind = readFileSync(main('blind.json'));
assert.equal(sha(blind),'469adf4fba65d2e43b263c17ed766bfe9f7ac01d41e1dc2e3fdfdcaaf12f80fc');
const all = JSON.parse(blind);
assert.equal(all.length,128);
const rankId = id => sha('dsh-mem0-infer-audit/'+id);
const ids = all.map(row=>row.id).sort((a,b)=>rankId(a).localeCompare(rankId(b),'en')).slice(0,24);
const manifest = JSON.stringify({candidate:hash,ids},null,2);
if (stage === 'ids') {
  if(existsSync(here('manifest.json'))) assert.equal(readFileSync(here('manifest.json'),'utf8'),manifest);
  else writeFileSync(here('manifest.json'),manifest,{flag:'wx'});
  console.log('manifest rows',ids.length,'sha256',sha(manifest));
  process.exit();
}
assert.equal(readFileSync(here('manifest.json'),'utf8'),manifest);
const sample = ids.map(id=>all.find(q=>q.id===id));
const logTo = (name,row)=>appendFileSync(out(name),JSON.stringify(row)+'\n');
const readLog = (name)=>existsSync(name)?readFileSync(name,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
const original=readLog(here('rows.jsonl'));
const incomplete=new Set([...readLog(here('failed.jsonl')).map(r=>r.id),...original.filter(r=>r.audit.llm.some(c=>c.finish!=='stop')).map(r=>r.id)]);
if (stage === 'read') {
  const fixes=repair?readLog(out('rows.jsonl')):[];
  if(repair) assert.equal(fixes.length,incomplete.size);
  const contexts = new Map([...original,...fixes].map(row=>[row.id,row.context]));
  assert.equal(contexts.size,24);
  const own = new Map([...readLog(here('reader.jsonl')),...(repair?readLog(out('reader.jsonl')):[])].map(row=>[row.key,row]));
  const results = [];
  for(const q of sample) {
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
assert.equal(JSON.parse(readFileSync(here('../node_modules/mem0ai/package.json'))).version,'3.3.1');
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
    const transmitted=isEmbed?data:JSON.stringify({...params,max_tokens:640,cache_prompt:true});
    const upstream=await fetch('http://127.0.0.1:'+(isEmbed?'19872':repair?'19944':'19943')+req.url,{method:'POST',headers:{'content-type':'application/json'},body:transmitted,signal:AbortSignal.timeout(300000)});
    if(!upstream.ok) {
      const error=(await upstream.json()).error;
      audit.transportErrors.push({path:req.url,status:upstream.status,reason:String(error?.type??error?.code??'provider rejected request'),message:String(error?.message??'').slice(0,240)});
      res.writeHead(upstream.status,{'content-type':'application/json'}).end(JSON.stringify({error:{message:'Audited upstream rejected request',type:error?.type}}));
      return;
    }
    if(isEmbed) { await verifyEmbeddings(upstream,data,512); audit.embedCalls++; }
    const payload=Buffer.from(await upstream.arrayBuffer());
    if(!isEmbed) {
      assert.equal(params.model,'qwen-1.5b');assert.equal(params.response_format.type,'json_object');
      const output=JSON.parse(payload),choice=output.choices[0];
      let schema='invalid-json';
      try {
        const body=JSON.parse(choice.message.content);
        const validRecord=m=>m&&typeof m.id==='string'&&typeof m.text==='string'&&
          (!Object.hasOwn(m,'attributed_to')||['user','assistant'].includes(m.attributed_to))&&
          (!Object.hasOwn(m,'linked_memory_ids')||Array.isArray(m.linked_memory_ids)&&m.linked_memory_ids.every(v=>typeof v==='string'));
        schema=Array.isArray(body?.memory)?body.memory.every(validRecord)?'sdk-schema':'relaxed-shape':'missing-memory-array';
      } catch {}
      audit.llm.push({status:upstream.status,finish:choice.finish_reason,tokens:output.usage,shape:schema,promptHash:sha(data),resultHash:sha(choice.message.content)});
    }
    res.writeHead(upstream.status,{'content-type':'application/json'}).end(payload);
  } catch(e) { audit.transportErrors.push(String(e));res.writeHead(502).end('Local audited provider failed'); }
});
await new Promise(resolve=>proxy.listen(0,'127.0.0.1',resolve));
const baseURL='http://127.0.0.1:'+proxy.address().port+'/v1';
const factory=new Memory({llm:{provider:'openai',config:{model:'qwen-1.5b',apiKey:'local',baseURL,timeout:300000}},embedder:{provider:'openai',config:{model:'bge-small-zh-v1.5',apiKey:'local',baseURL,embeddingDims:512}},vectorStore:{provider:'memory',config:{dimension:512,dbPath:join(tmp,'mem.db')}},historyDbPath:join(tmp,'history.db')});
try {
  for(const q of sample) {
    if(repair && !incomplete.has(q.id))continue;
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
