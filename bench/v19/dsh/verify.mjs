// Node.js 24. Offline verification of the frozen single-history transcripts.
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {score} from './score.mjs';
const path=f=>new URL(f,import.meta.url),read=f=>readFileSync(path(f),'utf8').replaceAll('\r\n','\n');
const sha=s=>createHash('sha256').update(s).digest('hex'),hash=x=>sha(JSON.stringify(x,null,2)+'\n');
const data=JSON.parse(read('stress.json')),rows=data.cases,protocol=data.protocol,history=data.history;
assert.equal(hash(data),'58fef3d1a67723de04eb29c34bb5f129ffef544cd148dac0d419ab454fd4bc8b');
assert.equal(data.candidate.archiveSha256,'641dd34a170058cbaac03d0145b3a8df980ae314fa5b4df8ce60d72b6d23c56e');
assert.equal(hash(protocol),'3d02029795a8fd6248c233ec13f175a842da17778421543d93f7ee0591dec2fb');
assert.equal(data.candidate.protocol,hash(protocol));
assert.equal(sha(read('score.mjs')),protocol.fingerprints['public/score.mjs']);
assert.equal(hash(rows.map(({id,category,query})=>({id,category,query}))),protocol.casesSha256);
assert.equal(hash(Object.fromEntries(rows.map(r=>[r.id,r.gold]))),protocol.goldSha256);
assert.equal(hash(history),protocol.historySha256);
assert.equal(hash(rows.map(({candidate,...r})=>r)),'4f6e2747390caae0a2c6036737ed52c244996cc557ac3e3b3e54767fbaee485a');
assert.equal(data.publicBaseline,'4f6e2747390caae0a2c6036737ed52c244996cc557ac3e3b3e54767fbaee485a');
assert.equal(data.locks.rawRetrieval,'61a03a661a2fede1a6805676e59d9ffb754b4395a9c936d07380e3fa66ce4057');
assert.equal(data.locks.inferRetrieval,'da1a360d557dd8f3973a4e39c74638c72b11dd7dd254a750373115dd5270bced');
assert.equal(data.rawBaseline,'16eab29fb4e3a8b84b84969f06c88cebdefbb3b59fed78ac184a2bfbef3e3014');
assert.equal(rows.length,32);
assert.equal(history.length,88);
assert.equal(new Set(rows.map(r=>r.id)).size,32);
assert.equal(new Set(history.map(r=>r.text)).size,88);
const groups=['raw','infer','candidate'];
const categories=['people','time','quantity','abstention'];
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const subset=(xs,field)=>sum(xs.map(x=>x[field]??0));
const distribution=xs=>{
 const ordered=[...xs].sort((a,b)=>a-b);
 const q=p=>ordered.length?ordered[Math.ceil(ordered.length*p)-1]:null;
 return {n:ordered.length,totalMs:sum(ordered),p50Ms:q(.5),p95Ms:q(.95),maxMs:q(1)};
};
const checkOrder=(xs,key)=>{
 const hashes=xs.map(s=>sha(protocol.shuffle.seed+'|'+key+'|'+s));
 assert.deepEqual(hashes,[...hashes].sort());
};
checkOrder(history.map(r=>r.text),'source');
checkOrder(rows.map(r=>r.query),'query');
assert.deepEqual(protocol.categoryCounts,{quantity:12,time:8,people:6,abstention:6});
for(const category of categories)assert.equal(rows.filter(r=>r.category===category).length,protocol.categoryCounts[category]);
assert.equal(new Set(rows.flatMap(x=>x.gold.relevantPositions)).size,64);
let sessions=0;
for(const r of rows){
 const rel=r.gold.relevantPositions;
 assert(rel.length===2&&new Set(rel).size===2&&rel.every(n=>n>=1&&n<=88));
 assert(score(r,r.gold.answer).ok&&!score(r,'').ok);
 for(const k of groups){
  const a=r[k],main=data.calls.filter(x=>x.group===k&&x.id===r.id&&x.cap===768);
  assert.equal(typeof a.answer,'string');assert.equal(typeof a.evidence,'string');
  const ok=a.status==='completed';
  assert.equal(a.firstFailed,main.some(c=>!!c.error||c.finish==='length'));
  assert.equal(a.finish,main[0]?.finish??null);
  assert.equal(a.hostComplete,ok);
  assert.equal(a.complete,ok&&!a.firstFailed);
  const scored=ok?score(r,a.answer):null;
  assert.equal(a.hostOk,scored?.ok??false,r.id+' '+k);
  assert.equal(a.ok,a.complete&&scored.ok,r.id+' '+k);
  assert.equal(a.conclusion,scored?.last??null);
  sessions+=Number(a.session);
  if(k!=='candidate'){
   assert(a.results.length<=4&&a.results.length===a.scores.length);
   if(a.session)assert.equal(a.evidence,a.results.length?'相关历史记录：\n'+a.results.join('\n'):'');
   if(k==='raw')assert.deepEqual(a.positions.map(n=>history[n-1].text),a.results);
  }
 }
}
for(const w of data.candidateWrites){
 sessions+=Number(w.session);
 assert(typeof w.answer==='string'&&w.status);
}
assert.equal(data.sessions,sessions);
assert.equal(data.locks.protocol,hash(protocol));
assert.equal(data.incident.readerErrors,data.calls.filter(c=>c.error&&c.engine==='reader').length);
const checkMeter=(agg,list)=>{
 assert.equal(agg.calls,list.length);
 for(const k of ['input','output','cached'])assert.equal(agg[k],subset(list,k));
 assert.equal(agg.errors,list.filter(c=>c.error).length);
 assert.equal(agg.closed,list.filter(c=>c.disconnected).length);
 assert.equal(agg.earlyClose,list.filter(c=>c.closedMs!=null&&c.closedMs+200<c.ms).length);
 assert.deepEqual(agg.timing,distribution(list.map(c=>c.ms)));
 assert.equal(agg.missingUsage,list.filter(c=>c.input===null||c.output===null).length);
 assert.equal(sum(Object.values(agg.finishes)),list.length);
 for(const [finish,count] of Object.entries(agg.finishes))assert.equal(count,list.filter(c=>(c.finish??'unknown')===finish).length);
};
const checkVectors=(agg,list)=>{
 assert.equal(agg.calls,list.length);assert.equal(agg.texts,subset(list,'n'));assert.equal(agg.errors,list.filter(c=>c.status!==200).length);
 assert.equal(agg.input,subset(list,'tokens'));assert.equal(agg.padded,subset(list,'padded'));
 assert.deepEqual(agg.timing,distribution(list.map(c=>c.elapsedMs)));
};
checkVectors(data.embeddingsIncludingProbe,data.vectorCalls);
for(const key of groups){
 const u=data.usage[key],calls=data.calls.filter(c=>c.group===key),writes=data[key+'Writes'];
 const reader=calls.filter(c=>c.engine==='reader'),extractor=calls.filter(c=>c.engine==='extractor');
 assert.equal(reader.length+extractor.length,calls.length);
 assert.deepEqual(writes.map(w=>w.id),history.map(h=>h.id));
 assert.equal(u.attempts,rows.length);
 assert.equal(u.restores.n,rows.length);
 assert.deepEqual(u.questionTurns,distribution(rows.filter(r=>r[key].session).map(r=>r[key].dshMs)));
 assert.equal(u.readExtract,reader.filter(c=>c.readExtract).length);
 for(const [phase,agg] of Object.entries(u.embeddings))checkVectors(agg,data.vectorCalls.filter(c=>c.phase===phase&&c.group===key));
 checkMeter(u.reader,reader);
 for(const [limit,c] of Object.entries(u.caps)){
  assert(+limit<=768);checkMeter(c,reader.filter(x=>String(x.cap)===limit));
 }
 checkMeter(u.phaseCalls.write,reader.filter(c=>c.phase==='write'));
 checkMeter(u.phaseCalls.askPrimary,reader.filter(c=>c.phase==='ask'&&c.cap===768));
 checkMeter(u.phaseCalls.askOther,reader.filter(c=>c.phase==='ask'&&c.cap!==768));
 if(key!=='candidate'){
  const sdk=u.sdk;
  assert.equal(sdk.retrievalSha256,data.locks[key+'Retrieval']);
  assert.equal(sdk.calls,88);assert.equal(sdk.checks,32);assert.equal(sdk.returned,subset(writes,'returned'));
  assert.equal(sdk.emptyWrites,writes.filter(n=>!n.returned).length);assert.equal(sdk.failedWrites,writes.filter(n=>n.failed).length);
  assert.equal(sdk.searchErrors,rows.filter(r=>r[key].status==='sdk-error').length);
  assert.equal(sdk.searches,rows.length-sdk.searchErrors);
  assert.equal(sdk.retrieved,sum(rows.map(r=>r[key].results.length)));
  assert.equal(sdk.emptySearches,rows.filter(r=>r[key].status!=='sdk-error'&&!r[key].results.length).length);
  assert.deepEqual(sdk.writeTiming,distribution(writes.map(w=>w.ms)));
  assert.deepEqual(sdk.searchTiming,distribution(rows.map(r=>r[key].searchMs)));
  checkMeter(sdk.extractor,extractor);
  if(key==='raw'){assert.equal(extractor.length,0);assert.equal(sdk.frozen[0].rows,88)}
 }else{
  assert.equal(extractor.length,0);
  assert.deepEqual(u.writeTurns,distribution(writes.map(w=>w.ms)));
 }
}

function totals(items){
 return {n:items.length,...Object.fromEntries(groups.map(k=>[k,{complete:items.filter(r=>r[k].complete).length,correct:items.filter(r=>r[k].ok).length,hostComplete:items.filter(r=>r[k].hostComplete).length,hostCorrect:items.filter(r=>r[k].hostOk).length}]))};
}
const common=rows.filter(r=>groups.every(k=>r[k].complete));
const results={all:totals(rows),answerable:totals(rows.filter(r=>r.category!=='abstention')),common:totals(common),commonIds:common.map(r=>r.id)};
assert.deepEqual(results,data.totals);console.log(results);
for(const c of categories)console.log(c,totals(rows.filter(r=>r.category===c)));
function compare(items,k,field='ok'){
 const hits=items.filter(r=>r.candidate[field]).length,other=items.filter(r=>r[k][field]).length;
 const wins=items.filter(r=>r.candidate[field]&&!r[k][field]).length,losses=items.filter(r=>!r.candidate[field]&&r[k][field]).length;
 const n=wins+losses;
 let coeff=[1];
 for(let i=0;i<n;i++)coeff=Array.from({length:i+2},(_,j)=>(coeff[j-1]??0)+(coeff[j]??0));
 const tail=sum(coeff.slice(0,Math.min(wins,losses)+1));
 return {n:items.length,candidate:hits,[k]:other,wins,losses,p:Math.min(1,2*tail/(2**n))};
}
for(const k of ['raw','infer']){
 const tab={
 all:compare(rows,k),answerable:compare(rows.filter(r=>r.category!=='abstention'),k),
 pairComplete:compare(rows.filter(r=>r.candidate.complete&&r[k].complete),k),allComplete:compare(common,k),hostVisible:compare(rows,k,'hostOk')
 };
 assert.deepEqual(tab,data.comparisons[k]);console.log('candidate vs',k,tab);
}
const positions=data.inferWrites.flatMap((w,i)=>w.failed?[i+1]:[]);
const flagged=data.diagnostics.filter(x=>x.group==='infer'&&x.event==='failed-write');
assert.deepEqual(flagged.map(d=>d.position),positions);
for(const d of flagged){
 const w=data.inferWrites[d.position-1];
 assert.equal(d.id,w.id);
 assert.equal(d.t,w.t);assert.equal(d.ms,w.ms);
 const calls=data.calls.filter(c=>c.group==='infer'&&c.id===d.id&&c.engine==='extractor');
 assert.deepEqual(d.attempts,calls.map(c=>({t:c.t,ms:c.ms,event:c.error?'transport-error':c.finish??'upstream-error'})));
 assert.equal(d.types.includes('transport-error'),calls.some(c=>!!c.error));
 assert.equal(d.types.includes('length'),calls.some(c=>c.finish==='length'));
}
const retained=rows.filter(r=>r.gold.relevantPositions.every(n=>!positions.includes(n)));
const sub=data.sensitivity;
if(sub.registration){
 assert.equal(hash(sub.registration),'ff13fcdb6b7986b992dcd6356998ec2c736174fbd2d56d204960eed7fdd44655');
 for(const k of ['rawRetrieval','inferRetrieval','protocol'])assert.equal(sub.registration[k],data.locks[k]);
}
assert.deepEqual(sub.affectedSourcePositions,positions);
assert.deepEqual(sub.excludedIds,rows.filter(r=>!retained.includes(r)).map(r=>r.id));
assert.deepEqual(sub.counts,totals(retained));assert.deepEqual(sub.answerable,totals(retained.filter(r=>r.category!=='abstention')));
for(const k of ['raw','infer'])assert.deepEqual(sub.pairs[k],compare(retained,k));
console.log('Directly affected source exclusion only',sub);
assert(existsSync(path('review.json')));
{
 const review=JSON.parse(read('review.json'));
 assert.equal(hash(review),'963b8a011799e082b2ac3bf160e180885edab73e2e055992d8e82da74712798a');
 assert.equal(review.reportSha256,sha(read('stress.json')));
 const entries=groups.flatMap(key=>rows.map(r=>({id:r.id,key,digest:sha(r[key].answer+r.id),v:r[key]}))).sort((a,b)=>a.digest.localeCompare(b.digest));
 const same={},reviewed=new Map(review.items.map(r=>[r.ref,r]));
 const diffs=[],hits={raw:0,infer:0,candidate:0},blind=[],mapping=[];
 assert.equal(hash(review.items),review.itemsSha256);
 assert.equal(review.items.length,entries.length);
 assert.equal(reviewed.size,entries.length);
 for(const e of entries){
  const ref=e.digest.slice(0,12)+'-'+(same[e.digest]=(same[e.digest]??0)+1);
  const r=reviewed.get(ref);
  assert(r&&typeof r.ok==='boolean'&&typeof r.note==='string');
  const original=rows.find(x=>x.id===e.id);
  blind.push({ref,id:e.id,answer:e.v.answer,query:original.query,text:original.gold.relevantPositions.map(n=>history[n-1].text),reference:original.gold.answer,complete:e.v.hostComplete});
  mapping.push({ref,id:e.id,group:e.key,hostComplete:e.v.hostComplete,complete:e.v.complete,hostOk:e.v.hostOk,ok:e.v.ok});
  if(!e.v.hostComplete)assert(!r.ok);
  if(r.ok)hits[e.key]++;
  if(r.ok!==e.v.hostOk)diffs.push({id:e.id,key:e.key,program:e.v.hostOk,review:r.ok});
 }
 assert.equal(hash(blind),review.reviewInputSha256);
 assert.deepEqual(mapping,review.mapping);
 assert.deepEqual(diffs,review.differences);assert.deepEqual(hits,review.reviewedCorrect);
 console.log('Independent blinded AI review only',hits,diffs);
}
