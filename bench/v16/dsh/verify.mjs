// Node.js 24. Offline verification of first-answer transcripts.
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {score} from './score.mjs';
const path=f=>new URL(f,import.meta.url),read=f=>readFileSync(path(f),'utf8').replaceAll('\r\n','\n');
const sha=s=>createHash('sha256').update(s).digest('hex'),hash=x=>sha(JSON.stringify(x,null,2)+'\n');
const data=JSON.parse(read('stress.json')),rows=data.cases,protocol=data.protocol;
assert.equal(hash(data),'bd7a5f327b8c1422bcb1849d854646412ba918b6433d81dd66ee7d26a08a998f');
assert.equal(data.candidate.archiveSha256,'df12a03593da1fd9eeff96572fd4ba842fb27b09c3f207829bc1078d998c7dd5');
assert.equal(hash(protocol),'0e5ce442d91acf2127b0c1e22c081745d9022fa3c88db0b210a7607d139005d7');
assert.equal(hash(data.clarification),'011b6d5db84909aa7a573158a99b15481f8a963c2aa7d370d1eaec8731edc6ad');
assert.equal(data.candidate.protocol,hash(protocol));
assert.equal(data.clarification.protocol,hash(protocol));
assert.equal(sha(read('score.mjs')),protocol.fingerprints['public/score.mjs']);
assert.equal(hash(rows.map(({id,category,text,query})=>({id,category,text,query}))),protocol.casesSha256);
assert.equal(hash(Object.fromEntries(rows.map(r=>[r.id,r.gold]))),protocol.goldSha256);
assert.equal(hash(rows.map(({candidate,...r})=>r)),'694af543a64a89ba7a9ad9be25d03dc1d83c3a010bf78ba91eaeba693615026c');
assert.equal(data.publicBaseline,'694af543a64a89ba7a9ad9be25d03dc1d83c3a010bf78ba91eaeba693615026c');
assert.equal(rows.length,16);
assert.equal(new Set(rows.map(r=>r.id)).size,16);
const groups=['raw','infer','candidate'];
const categories=['people','time','quantity','abstention'];
const sum=xs=>xs.reduce((a,b)=>a+b,0);
for(const category of categories)assert.equal(rows.filter(r=>r.category===category).length,4);
let sessions=0;
for(const r of rows){
 assert.equal(r.text.length,4);
 assert.equal(new Set(r.text).size,4);
 const hashes=r.text.map(t=>sha(protocol.shuffle.seed+r.id+t));
 assert.deepEqual([...hashes].sort(),hashes);
 const rel=r.gold.relevantPositions;
 assert(rel.length===2&&new Set(rel).size===2&&rel.every(n=>n>=1&&n<=4));
 assert(score(r,r.gold.answer).ok&&!score(r,'').ok);
 for(const k of groups){
  const a=r[k];
  assert.equal(typeof a.answer,'string');assert.equal(typeof a.evidence,'string');
  const ok=a.status==='completed'&&(k!=='candidate'||a.writes.every(w=>w.status==='completed'));
  assert.equal(a.hostComplete,ok);
  assert.equal(a.complete,ok&&!a.firstFailed);
  const scored=ok?score(r,a.answer):null;
  assert.equal(a.hostOk,scored?.ok??false,r.id+' '+k);
  assert.equal(a.ok,a.complete&&scored.ok,r.id+' '+k);
  assert.equal(a.conclusion,scored?.last??null);
  sessions+=Number(!['interrupted','extraction-failed'].includes(a.status));
  if(k==='candidate'){
   if(a.status!=='interrupted')assert.equal(a.writes.length,4);
   sessions+=a.writes.length;
   for(const w of a.writes)assert(typeof w.answer==='string'&&w.status);
  }else{
   if(a.status==='extraction-failed'){
    assert.equal(k,'infer');assert.equal(a.retrieved,null);assert(!a.ok&&!a.hostOk&&!a.answer);continue;
   }
   assert(a.writes.length===4&&a.retrieved>=0&&a.retrieved<=4);
   if(a.status!=='interrupted')assert(a.retrieved?a.evidence.startsWith('相关历史记录：\n'):!a.evidence);
   if(a.status==='max-tokens')assert.equal(a.finish,'length');
   if(k==='raw')assert(!a.extractionFinishes.length&&a.writes.every(n=>n>0));
   if(k==='infer')assert(a.extractionFinishes.length>=4&&a.extractionFinishes.every(s=>s==='stop'));
  }
 }
}
assert.equal(data.sessions,sessions);
for(const key of groups){
 const u=data.usage[key];
 assert.equal(u.attempts,rows.length);
 const caps=Object.values(u.caps);
 for(const [limit,c] of Object.entries(u.caps)){
  assert(+limit<=768);
  assert.equal(c.calls,sum(Object.values(c.finish)));
 }
 for(const field of ['calls','input','output','cached'])assert.equal(u.reader[field],sum(caps.map(c=>c[field])));
 if(key!=='candidate'){
  const sdk=u.sdk,writes=rows.flatMap(r=>r[key].writes),retrieved=rows.map(r=>r[key].retrieved).filter(x=>x!==null);
  assert.equal(sdk.calls,writes.length);assert.equal(sdk.returned,sum(writes));
  assert.equal(sdk.emptyWrites,writes.filter(n=>!n).length);
  assert.equal(sdk.searches,retrieved.length);assert.equal(sdk.retrieved,sum(retrieved));assert.equal(sdk.emptySearches,retrieved.filter(n=>!n).length);
  assert.equal(sdk.failures,rows.length-retrieved.length);
  assert.equal(sdk.extractor.calls,sum(rows.map(r=>r[key].extractionFinishes.length)));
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
assert(existsSync(path('review.json')));
{
 const review=JSON.parse(read('review.json'));
 assert.equal(hash(review),'c48f5cfd4733776769d6c597cfde8b33e2d5cf7dfbe8c535d8928ef79c6f32c3');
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
  blind.push({ref,id:e.id,answer:e.v.answer,query:original.query,text:original.text,reference:original.gold.answer,complete:e.v.hostComplete});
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
