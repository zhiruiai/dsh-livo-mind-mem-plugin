import assert from 'node:assert/strict';
import test from 'node:test';
import { planTurn } from '../lib/retrieval/reasoner.js';

const input = {provider:'test', model:'test', text:'My timezone is UTC. Call me Jo.',
  states:[{key:'name',value:'Kai',mode:'explicit'}]};

function model(answer, finish = 'stop') {
  const text = JSON.stringify(answer);
  return {async *stream() {
    yield {type:'reasoning-delta',index:0,text:'unused'};
    yield {type:'text-delta',index:1,text:text.slice(0,8)};
    yield {type:'block-end',index:1,block:{type:'text',text}};
    yield {type:'finish',reason:{kind:finish}};
  }};
}

test('model selections and writes stay within the visible states and the human source', async () => {
  const fact = {key:'name',value:'Jo',kind:'preference',mode:'explicit'};
  const r = await planTurn({...input,llm:model({facts:[fact,{...fact,value:'invented'}],
    keys:['someone-else','name'],use:'explicit',intent:'A serious ungrounded suggestion.'})});
  assert.deepEqual(r.keys,['name']);
  assert.deepEqual(r.facts.map(x => x.quote),['Jo']);
  assert.equal(r.intent,'');
});

test('conflicting extractions for one canonical key leave independent facts usable', async () => {
  const field = {key:'timezone',value:'UTC',kind:'fact',mode:'explicit'};
  const r = await planTurn({...input,llm:model({facts:[field,{...field,key:'时区',value:'Jo'},
    {...field,key:'name',value:'Jo'}],keys:[],use:'skip',intent:''})});
  assert.deepEqual(r.facts.map(x=>x.key),['name']);
});

test('partial JSON or non-stop finish falls back, while user cancellation propagates', async () => {
  assert.equal(await planTurn({...input,llm:model({},'max-tokens')}),null);
  const cancelled = new AbortController();
  cancelled.abort();
  await assert.rejects(planTurn({...input,llm:model({}),signal:cancelled.signal}),{name:'AbortError'});
});
