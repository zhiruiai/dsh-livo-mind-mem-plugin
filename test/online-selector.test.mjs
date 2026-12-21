import assert from 'node:assert/strict';
import test from 'node:test';
import {selectOnlineEvidence as select} from '../lib/retrieval/online-selector.js';

const records=[
  {key:'room',kind:'fact',mode:'explicit',cue:'工作间',value:'南侧阁楼',evidence:[{id:'msg-A',text:'我现在的工作间是南侧阁楼。'}]},
  {key:'autofocus',kind:'commitment',mode:'adapt',cue:'开拍',value:'先检查对焦。',evidence:[{id:'msg-B',text:'这段敏感回忆不应展示'}]},
];
const input={text:'我的工作间在哪？',role:'助理',provider:'local',model:'qwen',candidates:records,isCurrent:()=>true};
function adapter(answer,inspect,end='stop') {
  return {async *stream(req) {
    inspect?.(req);
    const value=typeof answer==='string'?answer:JSON.stringify(answer);
    yield {type:'text-delta',index:1,text:value.slice(0,5)};
    yield {type:'block-end',index:1,block:{type:'text',text:value}};
    yield {type:'finish',reason:{kind:end}};
  }};
}
test('selection prompts are independent of opaque workspace and source identifiers',async()=>{
  const prompts=[];
  for (const id of ['a','b']) {
    const role=id.repeat(64);
    const candidates=[{...records[0],evidence:[{...records[0].evidence[0],id}]}];
    const llm=adapter({intent:'fact',ids:[1]},req=>prompts.push(req.messages[0].content[0].text));
    const result=await select({...input,candidates,role,llm});
    assert.deepEqual(result.sourceIds,[id]);
  }
  assert.equal(prompts.length,2);
  assert.equal(prompts[0],prompts[1]);
  assert.equal('role' in JSON.parse(prompts[0]),false);
});

test('the short scene decision can abstain with zero and cannot choose a factual record',async()=>{
  const base={...input,behaviorOnly:true,text:'我就要拍第一张了。'};
  const act=await select({...base,llm:adapter('1',req=>{
    const {options}=JSON.parse(req.messages[0].content[0].text);
    assert.deepEqual(options.map(r=>r.cue),['开拍']);
    assert.ok(!JSON.stringify(options).includes('敏感回忆'));
  })});
  assert.deepEqual(act.sourceIds,['msg-B']);
  assert.equal(act.use,'adapt');
  assert.equal((await select({...base,llm:adapter('0')})).use,'skip');
  assert.equal(await select({...base,llm:adapter('2')}),null);
});
test('model selects a numbered source and a bounded response intention',async()=>{
  const data=await select({...input,recent:['我问的是我的工作间。'],llm:adapter({intent:'fact',ids:[1]},req=>{
    const payload=JSON.parse(req.messages[0].content[0].text);
    assert.deepEqual(payload.recent,['我问的是我的工作间。']);
    assert.equal(payload.options[0].source,records[0].evidence[0].text);
    assert.equal(payload.options[1].source,undefined);
    assert.doesNotMatch(JSON.stringify(payload),/msg-A|msg-B|敏感回忆/u);
  })});
  assert.deepEqual(data.keys,['room']);assert.deepEqual(data.sourceIds,['msg-A']);assert.equal(data.use,'explicit');
  assert.ok(data.intent && !data.intent.includes('阁楼'));
  const adapt=await select({...input,llm:adapter({intent:'adapt',ids:[2]})});
  assert.deepEqual(adapt.sourceIds,['msg-B']);assert.equal(adapt.use,'adapt');
});
test('abstention, model failure, unpublished evidence and action escalation stay distinct',async()=>{
  const abstain={use:'skip',keys:[],sourceIds:[],intent:''};
  assert.deepEqual(await select({...input,candidates:[]}),abstain);
  assert.deepEqual(await select({...input,llm:adapter({intent:'skip',ids:[]})}),abstain);
  for(const a of [{intent:'fact',ids:[3]},{intent:'fact',ids:[2]},{intent:'adapt',ids:[1]},{intent:'fact',ids:[]},{intent:'skip',ids:[1]},
    {intent:'boundary',ids:[1]},{intent:'fact',ids:[1],madeUpAnswer:'yes'},{intent:'fact',ids:[1,1]},'ordinary unstructured text']) {
    assert.equal(await select({...input,llm:adapter(a)}),null,JSON.stringify(a));
  }
  assert.equal(await select({...input,candidates:[{...records[0],evidence:[]}],llm:adapter({intent:'fact',ids:[1]})}),null);
  assert.equal(await select({...input,llm:adapter({intent:'skip',ids:[]},null,'length')}),null);
  assert.equal(await select({...input,text:'我的胶片筒是什么颜色？',llm:adapter({intent:'fact',ids:[1]})}),null);
  assert.equal(await select({...input,text:'我的工作间在哪？',candidates:[{...records[0],value:'工作间在哪？',evidence:[{id:'A',text:'工作间在哪？'}]}],llm:adapter({intent:'fact',ids:[1]})}),null);
});
test('stale views, incompatible current claims and user cancellation cannot become selected facts',async()=>{
  let fresh=true,invoked=0;
  const llm=adapter({intent:'fact',ids:[1]},()=>{invoked++;fresh=false;});
  assert.equal(await select({...input,isCurrent:()=>false,llm}),null);assert.equal(invoked,0);
  assert.equal(await select({...input,isCurrent:()=>fresh,llm}),null);assert.equal(invoked,1);
  const candidates=[records[0],{...records[0],value:'北侧阁楼',evidence:[{id:'msg-C',text:'我的工作间是北侧阁楼。'}]}];
  assert.equal(await select({...input,candidates,llm:adapter({intent:'fact',ids:[1]})}),null);
  const clarify=await select({...input,candidates,llm:adapter({intent:'clarify',ids:[1,2]})});
  assert.deepEqual(clarify.sourceIds,['msg-A','msg-C']);
  const cancel=new AbortController();
  await assert.rejects(select({...input,llm:adapter({intent:'skip',ids:[]},()=>cancel.abort()),signal:cancel.signal}),{name:'AbortError'});
});
