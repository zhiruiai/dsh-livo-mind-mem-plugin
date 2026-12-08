import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {MemoryEngine} from '../lib/memory/engine.js';
import {consolidateEpisodes,resolveConsolidatedState} from '../lib/memory/consolidation.js';
import {topicProposer} from '../lib/retrieval/topic-proposer.js';

const scope={role:'coach',subject:'Lin',audience:['Lin']};
const read={...scope,at:100,text:'周末去哪里？'};
const write=(db,id,at,text,extra={})=>db.write({...scope,id,at,text,speaker:'Lin',facts:[],captureEpisodes:'conversation',...extra});
function using(t) {const e=new MemoryEngine(':memory:');t.after(()=>e.close());return e;}

test('a later utterance can revise a uniquely identified old value with an auditable two-turn chain',async t=>{
  const engine=using(t);
  write(engine,'first',1,'周末我通常去北馆。');
  write(engine,'unrelated',2,'我昨天去南街买了一盆花。');
  write(engine,'change',3,'不再去北馆了，改去南馆。');
  const {states}=await consolidateEpisodes({engine,read});
  assert.equal(states.length,1);
  const [state]=states;
  assert.equal(state.value,'南馆');
  assert.deepEqual(state.sourceIds,['first','change']);
  assert.deepEqual(resolveConsolidatedState({engine,read,state:JSON.parse(JSON.stringify(state))}).evidence.map(e=>[e.id,e.text]),
    [['change','不再去北馆了，改去南馆。'],['first','周末我通常去北馆。']]);
  assert.equal(resolveConsolidatedState({engine,read:{...read,asOf:2},state}),null);
  assert.equal(resolveConsolidatedState({engine,read:{...read,audience:['Lin','Bo']},state}),null);
  assert.equal(resolveConsolidatedState({engine,read:{...read,role:'guest'},state}),null);
  assert.equal(resolveConsolidatedState({engine,read,state:{...state,value:'东馆'}}),null);
  write(engine,'retract',4,'我现在不去南馆了。');
  assert.equal(resolveConsolidatedState({engine,read,state}),null);
});

test('ambiguous subjects, tied conflicting changes and questions cannot produce current state',async t=>{
  const engine=using(t);
  write(engine,'a',1,'周末我通常去北馆。');
  write(engine,'b',2,'工作日我通常去北馆。');
  write(engine,'c',3,'不再去北馆了，改去南馆。');
  write(engine,'q',4,'我之前去的北馆现在换到南馆吗？');
  assert.deepEqual((await consolidateEpisodes({engine,read})).states,[]);
  write(engine,'d',5,'周末我现在改去东馆。');
  write(engine,'e',5,'周末我现在改去西馆。');
  assert.deepEqual((await consolidateEpisodes({engine,read})).states,[]);
});

test('a completed goal remains linked to the original goal and its completion',async t=>{
  const engine=using(t);
  write(engine,'goal',1,'我正在准备法语考试。');
  write(engine,'done',2,'我终于完成了法语考试。');
  const {states}=await consolidateEpisodes({engine,read});
  assert.deepEqual(states.map(s=>[s.kind,s.cue,s.value,s.sourceIds]),[
    ['goal','法语考试','我终于完成了法语考试',['goal','done']]]);
});

test('older competing topics remain relevant even outside the proposal window',async t=>{
  const engine=using(t);
  write(engine,'old',1,'工作日我通常去北馆。');
  write(engine,'near',2,'周末我通常去北馆。');
  write(engine,'change',3,'不去北馆了，改去南馆。');
  assert.deepEqual((await consolidateEpisodes({engine,read,maxEvents:2})).states,[]);
  write(engine,'topic',4,'周末我通常去西苑。');
  write(engine,'weekend',5,'周末我现在改去南馆。');
  const [state]=(await consolidateEpisodes({engine,read})).states;
  assert.equal(resolveConsolidatedState({engine,read,state:{...state,at:3,sourceIds:['near','change']}}),null);
});

test('optional nominations and stored hints use identical validation and recheck fresh source rights',async t=>{
  const engine=using(t);
  write(engine,'early',1,'我用薄荷茶当晚课的饮料。');
  write(engine,'now',2,'我现在把薄荷茶留给夜班喝。');
  write(engine,'others',3,'我们的薄荷茶放在外面。',{audience:['Lin','Bo']});
  write(engine,'sensitive',4,'我的旧门禁码是5814。');
  const hints=[{kind:'fact',cue:'薄荷茶',sourceIds:['early','now']},{kind:'fact',cue:'橙汁',sourceIds:['early','now']}];
  const proposed=await consolidateEpisodes({engine,read,propose:async ({events})=>{
    assert.deepEqual(events.map(e=>e.id),['early','now']);return hints;
  }});
  assert.equal(proposed.states.length,1);
  assert.deepEqual((await consolidateEpisodes({engine,read,hints})).states,proposed.states);
  const [state]=proposed.states;
  assert.equal(state.value,'我现在把薄荷茶留给夜班喝');
  assert.ok(resolveConsolidatedState({engine,read,state}));
  write(engine,'newer',5,'我现在把薄荷茶放回餐厅了。');
  assert.equal(resolveConsolidatedState({engine,read,state}),null);
  assert.deepEqual((await consolidateEpisodes({engine,read,hints})).states,[]);
});

test('a concurrent forget discards the pending model result even after database restart',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'consolidator-')), path=join(dir,'memory.sqlite');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  let engine=new MemoryEngine(path);
  write(engine,'early',1,'我用薄荷茶当晚课的饮料。');
  write(engine,'now',2,'我现在把薄荷茶留给夜班喝。');
  const second=new MemoryEngine(path), proposal={kind:'fact',cue:'薄荷茶',sourceIds:['early','now']};
  try {
    const saved=(await consolidateEpisodes({engine,read,hints:[proposal]})).states[0];
    const result=await consolidateEpisodes({engine,read,propose:async ()=>{
      second.forget({...scope,id:'erase',speaker:'Lin',at:6});return [proposal];
    }});
    assert.deepEqual(result.states,[]);
    engine.close();engine=new MemoryEngine(path);
    assert.equal(resolveConsolidatedState({engine,read,state:saved}),null);
  } finally {engine.close();second.close();}
});

test('DSH proposals use integer references and refuse invented cues, ids, and non-stop output',async()=>{
  const events=[{id:'hidden-id-one',at:1,text:'常看的书是云图。'},{id:'hidden-id-two',at:2,text:'我目前反复读云图。'}];
  const llm={async *stream(request) {
    const payload=request.messages[0].content[0].text;
    assert.ok(!payload.includes('hidden-id'));
    assert.equal(JSON.parse(payload)[1].n,2);
    const answer=JSON.stringify({topics:[{cue:'云图',sources:[2,1]},{cue:'幻觉',sources:[1,2]},
      {cue:'云图',sources:[1,3]},{cue:'云图',sources:[1,1]}]});
    yield {type:'text-delta',index:0,text:answer.slice(0,4)};
    yield {type:'block-end',index:0,block:{type:'text',text:answer}};
    yield {type:'finish',reason:{kind:'stop'}};
  }};
  const make=llm=>topicProposer({llm,provider:'local',model:'fixture'});
  assert.deepEqual(await make(llm)({events}),[{cue:'云图',kind:'fact',sourceIds:['hidden-id-one','hidden-id-two']}]);
  const unfinished={async *stream(){yield {type:'text-delta',index:0,text:'{"topics":[]}'};}};
  assert.deepEqual(await make(unfinished)({events}),[]);
  const aborted=AbortSignal.abort();
  await assert.rejects(make(llm)({events,signal:aborted}),{name:'AbortError'});
});

test('background topic nomination returns on deadline even if a provider ignores its abort signal',async()=>{
  const slow={async *stream(){await new Promise(done=>setTimeout(done,80));yield {type:'finish',reason:{kind:'stop'}};}};
  const propose=topicProposer({llm:slow,provider:'local',model:'fixture',timeoutMs:5});
  const events=[{id:'1',text:'我用薄荷茶当晚课的饮料。'},{id:'2',text:'我现在把薄荷茶留给夜班喝。'}];
  assert.deepEqual(await propose({events}),[]);
});
