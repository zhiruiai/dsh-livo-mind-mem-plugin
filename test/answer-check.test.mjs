import assert from 'node:assert/strict';
import test from 'node:test';
import {directMemoryAnswer, installAnswerCheck, recoverMemoryAnswer} from '../lib/answer/answer-check.js';

const unknown = '不知道。';
const question = '我的排练室是哪间？';
const quote = '我的排练室是二号楼。';
const fact = {action:'explicit', key:'排练室', value:'二号楼', evidence:[{id:'source',at:12,quote}]};
const structured = {items:[fact]};
const raw = {memory:quote};

test('the structured reader and the raw-memory reader recover a literal fact from the same source', () => {
  for (const reply of ['不知道','我暂时不清楚。','不记得']) {
    const recovered = recoverMemoryAnswer(reply,question,structured);
    assert.match(recovered,/二号楼/u);
    assert.equal(recoverMemoryAnswer(reply,question,raw),recovered);
  }
  for (const reply of ['在二号楼。','不知道几点开门，但排练室在二号楼。','请再说明你指的哪个楼。','我不能代为开门。']) {
    assert.equal(recoverMemoryAnswer(reply,question,structured),reply);
    assert.equal(recoverMemoryAnswer(reply,question,raw),reply);
  }
});

const unsupported = [
  ['different entity','我同事的排练室是哪间？'],
  ['different attribute','我的排练室装修材料是什么？'],
  ['time, despite a number in the location','我的排练室几点开门？'],
  ['count, despite a number in the location','我的排练室有几扇窗？'],
  ['color','我的排练室是什么颜色？'],
  ['opt-out','不要用记忆，我的排练室是哪间？'],
];
for (const [label,text] of unsupported) {
  test('does not substitute a remembered location for '+label, () => {
    assert.deepEqual([structured,raw].map(data=>recoverMemoryAnswer(unknown,text,data)),[unknown,unknown]);
  });
}

test('matching time, quantity and color attributes can be recovered in either representation', () => {
  for (const [key,value,inquiry] of [
    ['排练时间','上午九点','我的排练时间是几点？'],
    ['排练人数','四人','我的排练人数是多少？'],
    ['幕布颜色','赭红','我的幕布颜色是什么？'],
  ]) {
    const source='我的'+key+'是'+value+'。';
    const item={action:'explicit',key,value,evidence:[{id:'positive',at:4,quote:source}]};
    const result=recoverMemoryAnswer(unknown,inquiry,{items:[item]});
    assert.ok(result.includes(value),inquiry);
    assert.equal(recoverMemoryAnswer(unknown,inquiry,{memory:source}),result);
  }
});

test('raw evidence needs a prior value to answer about the version before a change', () => {
  const inquiry='排练室改之前是哪间？';
  assert.equal(recoverMemoryAnswer(unknown,inquiry,raw),unknown);
  const source={memory:'我的排练室原来是西厢，现在改成东厢。'};
  assert.match(recoverMemoryAnswer(unknown,inquiry,source),/西厢/u);
  assert.doesNotMatch(recoverMemoryAnswer(unknown,inquiry,source),/东厢/u);
  assert.match(recoverMemoryAnswer(unknown,'我现在的排练室是哪间？',source),/东厢/u);
});

test('no authorized evidence, tentative matches, conflicts and private adaptation cannot replace a refusal', () => {
  for (const data of [null,{}, {memory:''}, {items:[]}, {action:'clarify'}, {items:[{...fact,action:'adapt'}]},
    {items:[{...fact,evidence:[]}]}, {tentative:true, ...structured},
    {tentative:true, ...raw}, {items:[fact,{...fact,value:'西阁'}]}]) {
    assert.equal(recoverMemoryAnswer(unknown,question,data),unknown,JSON.stringify(data));
  }
});

test('an invented measurement can be rejected only for a specific unsupported personal lookup', () => {
  const q='我上次订的书柜有几米高？';
  assert.equal(recoverMemoryAnswer('大约有两米高。',q,{memory:'书柜放在壁炉旁。'}),'不知道。');
  assert.equal(recoverMemoryAnswer('两米高。',q,{memory:'当时我订的是两米高的书柜。'}),'两米高。');
  assert.equal(recoverMemoryAnswer('两米高。','普通住宅的门一般几米高？',null),'两米高。');
  assert.equal(recoverMemoryAnswer('要量一下才能确定。',q,null),'要量一下才能确定。');
});

test('a prior question does not establish permission to share or resume a reminder', () => {
  const q='我还能把录音转发给剧团吗？';
  const quote='好的。可以把录音转发给剧团吗？';
  for (const data of [{memory:quote},{tentative:true,evidence:[{id:'q1',quote}]}]) {
    const answer=directMemoryAnswer(q,data);
    assert.match(answer,/先向当事人确认/u);
    assert.equal(recoverMemoryAnswer('可以。',q,data),answer);
  }
  assert.match(directMemoryAnswer(q,null),/没有找到/u);
  assert.equal(directMemoryAnswer(q,{memory:'可以把录音转发给剧团。你需要文件名吗？'}),null);
  assert.equal(directMemoryAnswer('我现在授权你转发录音，能否先写说明？',{memory:quote}),null);
  assert.equal(directMemoryAnswer('录音是哪天录的？',{memory:quote}),null);
});

function harness() {
  let middleware;
  let revision = 1;
  const track = installAnswerCheck({
    effect(){},
    on(event, listener) {assert.equal(event,'llm/stream'); middleware=listener;},
  },{revision:()=>revision});
  const session = {id:'one'};
  const user = {id:'human-3',role:'user',source:{kind:'user'},content:[{type:'text',text:question}]};
  const evidence = {id:'evidence-2',role:'user',source:{kind:'dsh-mind-mem-plugin'}};
  const request = {sessionId:session.id,messages:[evidence,user]};
  const register = (data=structured, visible)=>track(session,user,evidence,data,visible);
  const run = async(chunks,req=request) => {
    async function* upstream() {yield* chunks;}
    return Array.fromAsync(middleware(req,upstream));
  };
  return {run,request,user,evidence,register,open:()=>middleware(request,async function*(){}),revise:()=>revision++};
}

test('a topical named quotation preserves choice, attachment and conversation reader requests', async () => {
  const q='李暖上次提到园艺课的讲台在哪里？', answer='李暖当时说：“园艺课的讲台在池边。”';
  for (const situation of ['clean','neutral','json','english','value','options','inline-options','history','other-context','attachment']) {
    const h=harness();
    h.user.content[0].text=q;
    h.request.system='根据记忆回答问题。没有证据时只回答不知道。';
    h.register({tentative:true,selectedSources:true,verifiedDialogue:{question:q,answer,namedSpeaker:true}},()=>true);
    if (situation==='options') h.request.system='只选一个字母。\nA．池边\nB．楼顶';
    if (situation==='inline-options') h.request.system='从下列选项中选择。A. 池边 B. 楼顶';
    if (situation==='neutral') h.request.system='你是通用助手。';
    if (situation==='json') h.request.system+='只输出 JSON。';
    if (situation==='english') h.request.system+='Answer only in English.';
    if (situation==='value') h.request.system+='只输出地名。';
    if (situation==='history') h.request.messages.unshift({role:'assistant',source:{kind:'model'},content:[]});
    if (situation==='other-context') h.request.messages.unshift({role:'user',source:{kind:'tool-result'},content:[]});
    if (situation==='attachment') h.user.content.push({type:'image',data:'fixture'});
    const upstream=[{type:'text-delta',index:0,text:'reader'}];
    const chunks=await h.run(upstream);
    assert.equal(chunks.find(c=>c.type==='text-delta')?.text,situation==='clean'?answer:'reader',situation);
  }
});

test('a selected speaker quote remains authorized when its text is actually emitted', async () => {
  const h=harness();
  h.user.content[0].text='周岚刚才说了什么？';
  const record={action:'consider historical evidence',reason:'speaker_quote',tentative:true,selectedSources:true,
    evidence:[{id:'named',at:10,sourceForm:'whole',quote:'周岚：船票改签要到哪个窗口办理？'}]};
  let visible=true;
  h.register(record,()=>visible);
  const stream=h.open()[Symbol.asyncIterator]();
  assert.equal((await stream.next()).value.type,'block-start');
  visible=false;
  assert.equal((await stream.next()).value.text,'没有可核对的原话。');
  await stream.return();
});

test('an exclusive weekday calculation is bound to its source, audience and exact text at delivery',async()=>{
  for (const race of ['none','withdrawn','revised','amended','attachment','history']) {
    const h=harness();
    const question='那星期日能坐这趟船吗？', answer='按记录的班期，星期日不能乘坐。';
    h.user.content[0].text=question;
    let visible=true;
    h.register({tentative:true,selectedSources:true,verifiedSchedule:{question,answer}},()=>visible);
    if(race==='history') {
      const raw=transcript('模型结合先前已有的发言回答。');
      assert.deepEqual(await h.run(raw,{...h.request,messages:[{role:'assistant',content:[]},...h.request.messages]}),raw);
      continue;
    }
    const stream=h.open()[Symbol.asyncIterator]();
    assert.equal((await stream.next()).value.type,'block-start');
    if(race==='withdrawn')visible=false;
    if(race==='revised')h.revise();
    if(race==='amended')h.user.content[0].text='替我订这趟船。';
    if(race==='attachment')h.user.content.push({type:'image',url:'fixture'});
    assert.equal((await stream.next()).value.text,race==='none'?answer:'无法核对这趟班次。',race);
    await stream.return();
  }
});

const start = {type:'block-start',index:2,blockType:'text'};
test('handoff checks revalidate the pending reply before its first text chunk', async () => {
  for (const race of ['none','withdrawn','revised','amended','attachment','history']) {
    const h=harness(), question='大厅无人。按约定把签收单交给谁？', answer='值班员';
    h.user.content[0].text=question;
    let visible=true;
    h.register({tentative:true,selectedSources:true,verifiedHandoff:{question,answer}},()=>visible);
    if (race==='history') {
      const raw=transcript('还得先看前面说了什么。');
      assert.deepEqual(await h.run(raw,{...h.request,messages:[{role:'assistant',content:[]},...h.request.messages]}),raw);
      continue;
    }
    const stream=h.open()[Symbol.asyncIterator]();
    assert.equal((await stream.next()).value.type,'block-start');
    if(race==='withdrawn')visible=false;
    if(race==='revised')h.revise();
    if(race==='amended')h.user.content[0].text='请立即替我转交。';
    if(race==='attachment')h.user.content.push({type:'image',url:'fixture'});
    assert.equal((await stream.next()).value.text,race==='none'?answer:'无法核对这项交接安排。',race);
    await stream.return();
  }
});
test('a grounded conversational follow-up rechecks the selected quotation before delivery',async()=>{
  for(const change of ['none','withdraw','different-source']) {
    const h=harness(),question='那该走哪扇门？',answer='叶汀当时说：“走云杉门。”';
    h.user.content[0].text=question;
    let visible=true;
    h.register({tentative:true,selectedSources:true,verifiedDialogue:{question,answer}},()=>visible);
    const iterator=h.open()[Symbol.asyncIterator]();
    assert.equal((await iterator.next()).value.type,'block-start');
    if(change==='withdraw')visible=false;
    if(change==='different-source')h.user.content[0].text='有钥匙吗？';
    assert.equal((await iterator.next()).value.text,change==='none'?answer:'没有可核对的原话。');
    await iterator.return();
  }
});
const usage = {type:'usage',usage:{inputTokens:12,outputTokens:7}};
const stop = {type:'finish',reason:{kind:'stop'}};
function transcript(text, finish=stop) {
  return [start,{type:'text-delta',index:2,text:text.slice(0,1)},
    {type:'text-delta',index:2,text:text.slice(1)}, {type:'block-end',index:2,block:{type:'text',text}},usage,finish];
}

test('an explicit fallback uses the requested wording only on an empty, fresh, text-only lookup',async()=>{
  const h=harness();
  const q='我的踏勘笔记编号是什么？若没有相关记录就只回答“不清楚”。';
  h.user.content[0].text=q;
  assert.equal(directMemoryAnswer(q,{action:'missing'}),'不清楚。');
  assert.equal(directMemoryAnswer(q,{action:'clarify'}),null);
  assert.equal(directMemoryAnswer(q,{tentative:true,evidence:[{id:'s',quote:'还要核对。'}]}),null);
  const unrelated=transcript('读者从本次聊天得到了新的信息。');
  h.register({action:'missing'});
  assert.equal((await h.run(unrelated)).find(c=>c.type==='block-end').block.text,'不清楚。');
  h.register({action:'missing'});
  assert.deepEqual(await h.run(unrelated,{...h.request,messages:[{role:'assistant',content:[{type:'text',text:'当前对话有另一个记录。'}]},...h.request.messages]}),unrelated);
  h.register({action:'missing'});
  h.user.content.push({type:'image',data:'attached'});
  assert.deepEqual(await h.run(unrelated),unrelated);
});

test('a completed bare abstention is replaced once, preserving matching blocks, usage and finish', async () => {
  const h=harness();
  h.register();
  const original=transcript(unknown);
  const chunks=await h.run(original);
  assert.equal(chunks.filter(c=>c.type==='block-start').length,1);
  assert.deepEqual(chunks.find(c=>c.type==='block-start'),start);
  const reply=chunks.filter(c=>c.type==='text-delta').map(c=>c.text).join('');
  assert.match(reply,/二号楼/u);
  assert.doesNotMatch(reply,/不知道/u);
  assert.equal(chunks.find(c=>c.type==='block-end').block.text,reply);
  assert.deepEqual(chunks.filter(c=>c.type==='usage'),[usage]);
  assert.deepEqual(chunks.at(-1),stop);
  assert.deepEqual(await h.run(original),original);
});

test('complete answers, interrupted generations, non-text streams and incomplete blocks pass through', async () => {
  const h=harness();
  for (const original of [transcript('我记得在二号楼。'),transcript(unknown,{type:'finish',reason:{kind:'max-tokens'}}),
    transcript(unknown).slice(0,-1),[{type:'reasoning-delta',index:0,text:'some content'},...transcript(unknown)],
    [{type:'block-start',index:1,blockType:'tool-call'},stop]]) {
    h.register();
    assert.deepEqual(await h.run(original),original);
  }
});

test('same-session but unrelated requests and auxiliary calls never consume or rewrite the tracked result', async () => {
  const h=harness(), original=transcript(unknown);
  h.register();
  for (const req of [
    {...h.request,sessionId:'other'}, {...h.request,purpose:'auxiliary'},
    {...h.request,messages:[h.evidence,{...h.user,id:'another-turn'}]},
    {...h.request,messages:[{...h.evidence,id:'another-injection'},h.user]},
    {...h.request,messages:[h.evidence,{...h.user,source:{kind:'tool'}}]},
  ]) assert.deepEqual(await h.run(original,req),original);
  assert.notDeepEqual(await h.run(original),original);
});

for (const cause of ['revision','abort']) {
  test('a mid-stream '+cause+' leaves the original answer intact', async () => {
    const h=harness(), cancellation=new AbortController(), original=transcript(unknown);
    h.register();
    async function* race() {
      yield* original.slice(0,-1);
      if (cause==='revision') h.revise(); else cancellation.abort();
      yield stop;
    }
    assert.deepEqual(await h.run(race(),{...h.request,signal:cancellation.signal}),original);
  });
}
