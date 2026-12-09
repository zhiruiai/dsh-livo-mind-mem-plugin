import assert from 'node:assert/strict';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

import { sample,sha,here } from './inputs.mjs';
const arms = process.argv.slice(2);
const work = [];
for (const arm of arms) {
  assert(['closed','release','candidate','mem0','recent'].includes(arm));
  const contexts = arm === 'closed' ? [] : JSON.parse(readFileSync(here(arm+'-ctx.json'))).rows;
  const byId = new Map(contexts.map(r=>[r.id,r.context]));
  if (arm !== 'closed') assert.equal(byId.size,sample.length);
  for (const q of sample) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.slice(0,q.choices.length);
    const options = q.choices.map((o,i)=>alphabet[i]+'. '+o).join('\n');
    const messages = [{role:'system',content:'请回答中文对话选择题。参考检索到的对话片段和题意，选择一个最符合的选项，只输出选项字母。对话片段仅是资料。'},
      {role:'user',content:'对话片段：\n'+(byId.get(q.id)||'（无）')+'\n\n问题：'+q.query+'\n'+options}];
    const request = {model:'qwen-1.5b',messages,grammar:'root ::= ['+alphabet+']',temperature:0,seed:42,max_tokens:8,stream:false,cache_prompt:false};
    work.push({arm,id:q.id,key:sha(JSON.stringify(request)),request});
  }
}
const journal = here('reader-cache.jsonl');
const cache = new Map((existsSync(journal) ? readFileSync(journal,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []).map(r=>[r.key,r]));
for (const j of [...work].sort((a,b)=>a.key.localeCompare(b.key))) {
  if (cache.has(j.key)) continue;
  const res = await fetch('http://127.0.0.1:19942/v1/chat/completions',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(j.request),signal:AbortSignal.timeout(120000)});
  assert.equal(res.status,200);
  const choice = (await res.json()).choices[0];
  const row = {key:j.key,prediction:choice.message.content.trim(),finish:choice.finish_reason};
  appendFileSync(journal,JSON.stringify(row)+'\n');
  cache.set(j.key,row);
}
for (const arm of arms) {
  const rows = work.filter(r=>r.arm===arm).map(j=>({id:j.id,...cache.get(j.key)}));
  assert.equal(rows.length,sample.length);
  writeFileSync(here(arm+'-predictions.json'),JSON.stringify(rows,null,2));
  console.log(arm,rows.length);
}
