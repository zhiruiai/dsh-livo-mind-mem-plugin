import assert from 'node:assert/strict';
import test from 'node:test';
import {createServer} from 'node:http';
import {MemoryEngine,extractFacts} from '../lib/memory/engine.js';
import {selectMemory} from '../lib/retrieval/selection.js';
import {responseContext} from '../lib/harness/plugin.js';
import {directMemoryAnswer,installAnswerCheck} from '../lib/answer/answer-check.js';
import {renderMemoryContext} from '../lib/answer/presentation.js';
import {realizeConversationAct} from '../lib/language/conversation-act.js';
import {spokenAgreementSource} from '../lib/language/cue-agreement.js';

const scope={role:'伴读',subject:'楠',speaker:'楠',audience:['楠']};
function setup(t) {
  const db=new MemoryEngine(':memory:');
  t.after(()=>db.close());
  const put=(id,at,text,more={})=>db.write({...scope,id,at,text,captureEpisodes:'conversation',...more});
  const read=(text,more={})=>db.recall({...scope,text,at:20,...more});
  return {db,put,read};
}
test('owned signal and requested wording must both be real source spans; the reader never sees their surrounding note',async t=>{
  const {put,db}=setup(t);
  const note='咱们把“纸鸢回架”当作口头信号。等我这么说时，你只回复这句话：抬头看一眼。';
  const [f]=extractFacts(note);
  assert.ok(note.includes(f.cue)&&note.includes(f.value)&&f.quote===note);
  put('note',1,note);
  const text='纸鸢回架。';
  const {result,plan,states}=await selectMemory({engine:db,read:{...scope,text,at:20},mind:true,
    provider:'test',model:'test',llm:{stream(){throw new Error('an exact signal should not need a model');}}});
  assert.equal(result.spokenAgreement,true);
  assert.equal(result.evidence[0].id,'note');
  const data=responseContext(result,plan,new Set(),states,text);
  assert.equal(directMemoryAnswer(text,data),'抬头看一眼。');
  assert.doesNotMatch(JSON.stringify(data),/纸鸢回架|当作口头信号/u);
});

test('an open-ended speech act can use the authorized action alone; other uses of the cue cannot activate it',t=>{
  const {read,put,db}=setup(t);
  const note='下次我亲口喊“青穗合围”，你就鼓励我一句，里面要用上“耐心”。';
  const receipt=put('note',1,note);
  const hit=read('青穗合围。');
  const data=responseContext(hit,null,new Set(),[],'青穗合围。');
  assert.equal(directMemoryAnswer('青穗合围。',data),null);
  assert.match(renderMemoryContext(data,'青穗合围。'),/鼓励我一句.*耐心/u);
  assert.doesNotMatch(JSON.stringify(data),/亲口喊|青穗合围/u);
  for(const text of ['她喊了青穗合围。','假如我说青穗合围呢？','“青穗合围”这句话的末字是什么？',
    '青穗没有合围。','青穗合围，但这回不按约定。','青穗合围了吗？','请把青穗合围译成英文。']) {
    assert.equal(read(text,{selection:{keys:receipt.keys}}).action,'skip',text);
    assert.ok(!db.listStates({...scope,at:20,text}).some(s=>s.key===receipt.keys[0]));
  }
});

test('scene evidence must be present in this turn; a private rule is not another speaker’s signal',t=>{
  const {read,put}=setup(t);
  put('scope',1,'我在编图册时把“纸燕落枝”当作信号。听我说这句时，请提醒我先数一遍草图。',{audience:['楠','丰']});
  assert.equal(read('纸燕落枝。').action,'skip');
  const text='我在编图册，纸燕落枝。';
  assert.equal(read(text).spokenAgreement,true);
  for(const extra of [{speaker:'丰',audience:['楠','丰']},{role:'航海课'},{subject:'丰',speaker:'丰',audience:['丰']},
    {audience:['楠','旁观者']},{speaker:undefined,audience:['楠','丰']}]) assert.equal(read(text,extra).action,'skip');
  assert.equal(read('我没在编图册，纸燕落枝。').action,'skip');
});

test('review, revocation, same-time conflict and an external request do not execute the old agreement',t=>{
  const {read,put}=setup(t);
  const note='当我说“素环闭合”时，请问我哪一步最难。';
  put('a',1,note);
  for(const doubt of ['我说“素环闭合”时，你会问我什么？','假设我说“素环闭合”，请你问我哪一步最难。']) {
    assert.ok(!extractFacts(doubt).some(f=>f.kind==='commitment'));
  }
  put('cancel',2,'我说“素环闭合”时，不要再问我哪一步最难。');
  assert.equal(read('素环闭合。').action,'skip');
  put('again',3,note);
  put('conflict',3,'当我说“素环闭合”时，请问我哪一步最轻松。');
  assert.equal(read('素环闭合。').action,'clarify');
  put('outside',4,'当我说“素环闭合”时，请把采购单发给主管。');
  assert.equal(read('素环闭合。').reason,'confirm_external_action');
  assert.equal(directMemoryAnswer('素环闭合。',responseContext(read('素环闭合。'),null)),null);
});

test('an extracted substring cannot authorize an act; a calendar rule starts on its actual local day',t=>{
  const {read,put,db}=setup(t);
  const snippet='当我说“砚池见底”时，请问我下次打算试哪一种笔。';
  const [f]=extractFacts(snippet);
  put('clipped',1,'只在我授权公开时。'+snippet,{facts:[{...f,quote:snippet}]});
  assert.equal(read('砚池见底。',{selection:{keys:[f.key]}}).action,'skip');
  const now=Date.UTC(2026,4,7,20);
  put('future',now,'从明天起，'+snippet,{timeZone:'UTC'});
  assert.equal(read('砚池见底。',{at:now+1}).action,'skip');
  assert.equal(read('砚池见底。',{at:now+6*3600_000}).spokenAgreement,true);
  db.forget({...scope,id:'erase',at:now+7*3600_000,key:f.key});
  assert.equal(read('砚池见底。',{at:now+8*3600_000}).action,'skip');
});

test('a generated utterance rechecks its live source and cannot issue provider tool calls',async t=>{
  const {db,put,read}=setup(t);
  const text='雁羽成扇。';
  const note=put('a',1,'我说“雁羽成扇”时，请鼓励我一句，里面要用上“勇气”。');
  const data=responseContext(read(text),null,new Set(),[],text);
  let listener;
  const track=installAnswerCheck({on:(_,fn)=>{listener=fn;},effect:()=>{}},db);
  const human={id:'turn',role:'user',source:{kind:'user'},content:[{type:'text',text}]};
  const evidence={id:'data',role:'user',source:{kind:'dsh-mind-mem-plugin'}};
  const run=async(original)=>{
    track({id:'chat'},human,evidence,data,()=>read(text).spokenAgreement===true);
    return Array.fromAsync(listener({sessionId:'chat',messages:[evidence,human],signal:new AbortController().signal},original));
  };
  async function* normal() {
    yield {type:'block-start',index:0,blockType:'text'};
    yield {type:'block-end',index:0,block:{type:'text',text:'有勇气继续，已经很棒了。'}};
    yield {type:'finish',reason:{kind:'stop'}};
  }
  const good=await run(normal);
  assert.equal(good.find(c=>c.type==='text-delta').text,'有勇气继续，已经很棒了。');
  const tools=await run(async function*(){yield {type:'block-start',blockType:'tool-call',index:0};});
  assert.ok(!JSON.stringify(tools).includes('tool-call'));
  assert.equal(tools.find(c=>c.type==='text-delta').text,'这次想让我怎么回应？');
  const lost=await run(async function*(){
    for await(const part of normal()){
      if(part.type==='finish') db.forget({...scope,id:'delete',at:19,key:note.keys[0]});
      yield part;
    }
  });
  assert.equal(lost.find(c=>c.type==='text-delta').text,'这次想让我怎么回应？');
});

const inventoryNote='我喜欢芒果。入库时，我会卡在清单这一步，今后遇到我说箱号怎么都找不到，请先提醒我看挂签，再提醒我翻登记簿。';
const inventoryQuery='我在入库，箱号怎么也查不到了。';
async function sceneEncoder(t,vector=()=>[1,0]) {
  const seen=[];
  const server=createServer(async (req,res)=>{
    const parts=[];
    for await(const chunk of req) parts.push(chunk);
    const {input}=JSON.parse(Buffer.concat(parts));
    seen.push(...input);
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({data:input.map((s,index)=>({index,embedding:vector(s,index)}))}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  return {seen,semantic:{url:'http://127.0.0.1:'+server.address().port+'/v1/embeddings',model:'fixture-encoder'}};
}

test('an unquoted scene needs independently matched current context and cue, preserves ordered steps and can be withdrawn',async t=>{
  const {db,put,read}=setup(t);
  const {semantic,seen}=await sceneEncoder(t);
  const note=put('note',1,inventoryNote);
  const input={...scope,text:inventoryQuery,at:20};
  assert.equal(read(inventoryQuery,{selection:{keys:note.keys}}).action,'skip');
  assert.equal(read('箱号怎么都找不到').action,'skip');
  assert.equal(await db.matchScene(input),null);
  const {result,states,plan}=await selectMemory({engine:db,read:input,semantic,reasoner:false});
  assert.equal(result.grounding,'matched_scene');
  assert.equal(result.verifiedScene,true);
  assert.equal(result.evidence[0].id,'note');
  const context=responseContext(result,plan,new Set(),states,inventoryQuery);
  assert.equal(directMemoryAnswer(inventoryQuery,context),'先看挂签，再翻登记簿。');
  assert.doesNotMatch(JSON.stringify(context),/芒果|我会卡在|箱号/u);
  assert.ok(seen.includes('箱号怎么都找不到') && seen.some(doc=>doc.includes('入库时') && doc.includes('箱号')));
  assert.doesNotMatch(seen.join(' '),/芒果|挂签|登记簿/u);
  assert.equal(result.stillScene(input),true);
  put('other',4,'我最喜欢的水果是荔枝。');
  assert.equal(result.stillScene(input),true);
  put('withdraw',6,'今后遇到我说箱号怎么都找不到，不要再提醒我查清单。');
  assert.equal(result.stillScene(input),false);
  assert.equal(await db.matchScene(input,{semantic}),null);
  put('restore',7,inventoryNote);
  const restored=await db.matchScene(input,{semantic});
  assert.equal(restored?.evidence[0].id,'restore');
  db.forget({...scope,key:note.keys[0],at:10,id:'erase'});
  assert.equal(restored.stillScene(input),false);
  assert.equal(await db.matchScene(input,{semantic}),null);
});

test('scene reports with wrong person, tense, outcome, context, audience or instruction are withheld before scoring',async t=>{
  const {db,put}=setup(t);
  const {semantic,seen}=await sceneEncoder(t);
  put('note',1,inventoryNote);
  const baseline={...scope,text:inventoryQuery,at:20};
  const changed=['我的同事在入库，箱号怎么也查不到了。','我昨天在入库，箱号怎么也查不到了。',
    '我在入库，箱号已经查到了。','我在入库，箱号怎么也查不到，后来总算找到了。','我想起“箱号怎么都找不到”，该怎么解释它？',
    '我在赶路，箱号怎么也查不到了。','我在入库，打印机怎么都修不好。',
    '我在入库，箱号怎么也查不到了，这次先听我说。','我在入库，假如我的箱号怎么都找不到呢？'];
  for(const text of changed) assert.equal(await db.matchScene({...baseline,text},{semantic}),null,text);
  for(const attr of [{speaker:'岑'},{subject:'岑',speaker:'岑',audience:['岑']},{role:'另一身份'},{audience:['楠','岑']},{asOf:1}]) {
    assert.equal(await db.matchScene({...baseline,...attr},{semantic}),null);
  }
  assert.deepEqual(seen,[]);
  put('outside',9,'今后遇到我说箱号怎么都找不到，请你把清单发给同事。');
  assert.equal(await db.matchScene(baseline,{semantic}),null);
  assert.deepEqual(seen,[]);
});

test('a shared topic alone, tied cues, or a fragment missing the original condition cannot authorize a semantic act',async t=>{
  const {db,put}=setup(t);
  const {semantic}=await sceneEncoder(t,s=>s==='箱号怎么都找不到'?[0,1]:[1,0]);
  const input={...scope,text:inventoryQuery,at:20};
  const f=extractFacts(inventoryNote)[0];
  put('clipped',1,'只有盘点员在场。'+inventoryNote,{facts:[f]});
  assert.deepEqual(db.listSceneCues(input),[]);
  put('allowed',2,inventoryNote);
  assert.equal(await db.matchScene(input,{semantic}),null);
  const {semantic:both}=await sceneEncoder(t);
  put('second',3,'入库时，今后遇到我说箱号怎么也认不出，请提醒我看侧边。');
  assert.equal(db.listSceneCues(input).length,2);
  assert.equal(await db.matchScene(input,{semantic:both}),null);
  put('concurrent',2,inventoryNote.replace('看挂签','查记录'));
  assert.equal(await db.matchScene(input,{semantic:both}),null);
});

test('two blank stems stay empty, and mixed authorization, extra work and ordinary facts are not speech scripts',()=>{
  const note='临摹时，我总觉得笔画不稳，以后听我说落笔怎么都控制不住，请给我两个开头，一个用“先描”，另一个用“试着”，余下我自己补。';
  const action=spokenAgreementSource(note);
  assert.equal(action.state,'live');
  assert.equal(realizeConversationAct(action.action,{allowScript:true}),'先描……\n试着……');
  assert.equal(realizeConversationAct(action.action),null);
  assert.equal(realizeConversationAct(action.action.replace('余下我自己补','把下文补齐'),{allowScript:true}),null);
  assert.equal(spokenAgreementSource(inventoryNote.replace('，再提醒我翻登记簿','，如果有人在场才继续')).state,'restricted');
  assert.equal(spokenAgreementSource(inventoryNote.replace('，再提醒我翻登记簿','，然后给主管发邮件')).state,'restricted');
  assert.equal(spokenAgreementSource('我听朋友说他以后遇到我说箱号怎么都找不到，请先提醒我查清单。'),null);
  assert.equal(spokenAgreementSource('我的台灯是绿色的。'),null);
});

test('a bare first-person saying is an exact cue including in legacy rows, but a complaint or a scoped rule is not',async t=>{
  const {db,put}=setup(t);
  const cue='木片上最后一颗露珠落下了',text='当我说'+cue+'，请问我今天想记住哪一种颜色。';
  const old={key:'when/'+cue,cue,value:'问我今天想记住哪一种颜色',mode:'adapt',kind:'commitment'};
  put('legacy',1,text,{facts:[old]});
  const input={...scope,text:cue+'。',at:20};
  const route=async(read)=>selectMemory({engine:db,read,mind:true,reasoner:false,provider:'unused',model:'unused',
    llm:{stream(){throw Error('literal recall must use the source');}}});
  const {result}=await route(input);
  assert.equal(result.evidence[0].id,'legacy');
  assert.equal(result.literalTrigger,true);
  assert.equal(result.grounding,'direct');
  assert.equal(directMemoryAnswer(input.text,responseContext(result,null,new Set(),[],input.text)),'你今天想记住哪一种颜色？');
  for(const source of ['轮到我朗读时，'+text,text.replace('当我说','以后听我抱怨')]) {
    put('qualified-'+source,2,source);
    assert.equal(db.recall(input).action,'skip');
  }
});
