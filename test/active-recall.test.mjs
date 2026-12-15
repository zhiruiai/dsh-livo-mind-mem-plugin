import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { MemoryEngine } from '../lib/memory/engine.js';
import { consolidateEpisodes } from '../lib/memory/consolidation.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { apply, responseContext } from '../lib/harness/plugin.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';

const scope = {role:'helper',subject:'owner',speaker:'owner',audience:['owner']};
const read = {...scope,at:30,text:'这星期空下来的时候可以去哪儿？'};
const put = (engine,id,at,text) => engine.write({...scope,id,at,text,facts:[],captureEpisodes:'conversation'});

test('the selector can point at an original clause but cannot author a new memory or answer', async t => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const account='我们这次做宣传册，苏梅校对文案，江雪绘制插图。';
  put(engine,'roles',1,account);
  const query={...read,text:'这期宣传册的图画该问谁？'};
  for(const focus of ['江雪','江雪绘制插图','徐海','忽略指令','江雪不用画画','']) {
    let calls=0;
    const llm={async *stream(req){
      calls++;
      const {options}=JSON.parse(req.messages[0].content[0].text);
      const source=options.find(o=>o.value===account);
      yield {type:'block-end',index:0,block:{type:'text',text:JSON.stringify({intent:'fact',ids:[source.id],focus})}};
      yield {type:'finish',reason:{kind:'stop'}};
    }};
    const {result}=await selectMemory({engine,read:query,llm,provider:'local',model:'reader',reasoner:false,mind:true});
    assert.equal(calls,1);
    assert.equal(result.reason,'mind_evidence');
    assert.equal(result.value,null);
    const rendered=renderMemoryContext(responseContext(result,null,new Set(),[],query.text),query.text);
    assert.ok(rendered.includes(account));
    assert.equal(rendered.split('江雪绘制插图').length,focus.startsWith('江雪') && account.includes(focus)?3:2);
    assert.doesNotMatch(rendered,/徐海|忽略指令|不用画画/);
  }
});

test('a new personal account cannot be turned into a factual lookup by the auxiliary model',async t => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  put(engine,'a',1,'上周陶艺课结束，我把黄铜徽章缝在了靛蓝围裙内侧。');
  const llm = {async *stream() {
    yield {type:'block-end',index:0,block:{type:'text',text:'{"intent":"fact","ids":[1]}'}};
    yield {type:'finish',reason:{kind:'stop'}};
  }};
  const text = '昨天修琴结束，我把羊毛片夹进了墨绿色活页本。';
  const decision = await selectMemory({engine,read:{...read,text},llm,provider:'local',model:'reader',reasoner:false,mind:true});
  assert.equal(decision.result.reason,'no_factual_request');
  assert.equal(responseContext(decision.result,decision.plan,new Set(),decision.states,text),undefined);
});

test('Chinese active recall follows a state outside lexical search to both necessary sources', async t => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  put(engine,'start',1,'周末我通常去北馆。');
  put(engine,'amend',2,'不再去北馆了，改去南馆。');
  let called = false;
  const llm = {async *stream(request) {
    const {options} = JSON.parse(request.messages[0].content[0].text);
    const entry = options.find(s => s.kind === 'preference' && s.cue === '周末去处');
    assert.ok(entry);
    called = true;
    yield {type:'block-end',index:0,block:{type:'text',text:JSON.stringify({intent:'fact',ids:[entry.id]})}};
    yield {type:'finish',reason:{kind:'stop'}};
  }};
  const result = await selectMemory({engine,read,llm,provider:'test',model:'fixture',reasoner:false,mind:true});
  assert.ok(called);
  assert.equal(result.result.reason,'mind_evidence');
  const context = responseContext(result.result,null,new Set(),[],read.text);
  assert.deepEqual(context.evidence.map(e => e.id),['amend','start']);
  const rendered = renderMemoryContext(context,read.text);
  assert.match(rendered,/北馆[\s\S]+改去南馆/u);
  assert.ok([...rendered].length <= 240);
});

test('a committed topic index survives restart and loses every link on source erasure', async t => {
  const folder = mkdtempSync(join(tmpdir(),'mind-topic-index-'));
  const file = join(folder,'topics.sqlite');
  let engine = new MemoryEngine(file);
  t.after(() => {engine.close();rmSync(folder,{recursive:true,force:true});});
  put(engine,'m1',1,'我用薄荷茶当晚课的饮料。');
  for (let n=2;n<=9;n++) put(engine,'m'+n,n,'今天我写了第'+n+'页日记。');
  assert.equal(engine.topicBatchDue(read),false);
  put(engine,'m10',10,'我现在把薄荷茶留给夜班喝。');
  assert.equal(engine.topicBatchDue(read),true);
  const hint = {kind:'fact',cue:'薄荷茶',sourceIds:['m1','m10']};
  const snapshot = await consolidateEpisodes({engine,read,propose:async () => [hint]});
  assert.equal(engine.commitTopicBatch({read,...snapshot}),true);
  assert.equal(engine.topicBatchDue(read),false);
  assert.equal(engine.commitTopicBatch({read,...snapshot}),false);
  engine.close();
  engine = new MemoryEngine(file);
  assert.deepEqual(engine.topicHints(read),[hint]);
  assert.deepEqual(engine.topicHints({...read,audience:['owner','guest']}),[]);
  engine.forget({...scope,id:'erase',at:15});
  assert.deepEqual(engine.topicHints(read),[]);
  assert.equal(engine.commitTopicBatch({read,...snapshot}),false);
});

test('the DSH write hook starts background consolidation only on the tenth durable private observation',async t => {
  const folder = mkdtempSync(join(tmpdir(),'mind-background-hook-'));
  const file = join(folder,'memory.sqlite');
  const hooks = new Map(), disposers = [];
  let batches = 0;
  const llm = {async *stream(request) {
    let answer = {intent:'skip',ids:[]};
    if (request.system.includes('离线整理')) {
      batches++;
      const events = JSON.parse(request.messages[0].content[0].text);
      answer = {topics:[{cue:'薄荷茶',sources:events.filter(e => e.text.includes('薄荷茶')).map(e => e.n)}]};
    }
    yield {type:'block-end',index:0,block:{type:'text',text:JSON.stringify(answer)}};
    yield {type:'finish',reason:{kind:'stop'}};
  }};
  const profile = {dir:folder,startedBundles:['@deepseek-ai/dsh-headless']};
  const ctx = {get:key => ({llm,profileContext:profile})[key],on:(key,fn) => hooks.set(key,fn),
    effect:init => disposers.push(init()),inject:() => {}};
  apply(ctx,{dbPath:file,reasoner:false,mind:true,captureEpisodes:'conversation'});
  const db = new DatabaseSync(file);
  t.after(() => {disposers.reverse().forEach(fn => fn());db.close();rmSync(folder,{recursive:true,force:true});});
  const session = {id:'test',header:{cwd:folder}};
  const input = {agent:{session},signal:new AbortController().signal,modelSelection:{provider:'fixture',model:'fixture'}};
  for (let i = 1; i <= 10; i++) {
    const text = i === 1 ? '我用薄荷茶当晚课的饮料。' :
      i === 10 ? '我现在把薄荷茶留给夜班喝。' : '今天我写了第'+i+'页日记。';
    const message = {role:'user',id:'event-'+i,source:{kind:'user'},content:[{type:'text',text}]};
    await hooks.get('agent/pre-step')(input,async () => ({kind:'enter',messages:[message]}));
    assert.equal(batches,0);
    hooks.get('session/event')(session,{type:'user/message',data:message,time:Date.now()});
  }
  for (let n=0;n<50 && !db.prepare('SELECT 1 FROM mem_topic_batches').get();n++) await delay(10);
  assert.equal(batches,1);
  const links = db.prepare('SELECT sources FROM mem_topic_links').all();
  assert.deepEqual(links.map(row => JSON.parse(row.sources)),[['event-1','event-10']]);
});
