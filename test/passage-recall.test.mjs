import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import test from 'node:test';
import {MemoryEngine} from '../lib/memory/engine.js';
import {rankPassages} from '../lib/retrieval/passage-recall.js';
import {selectMemory} from '../lib/retrieval/selection.js';

const scope = {role:'scribe',subject:'A',audience:['A']};
const query = '我的陶艺展览用了什么颜料？';
const read = {...scope,at:10,text:query};
function setup(t, options) {
  const e = new MemoryEngine(':memory:',options);
  t.after(()=>e.close());
  return e;
}
function note(e,id,text,extra={}) {
  return e.write({...scope,at:1,id,text,speaker:'A',captureEpisodes:'conversation',facts:[],...extra});
}
async function service(t,reply) {
  const requests=[];
  const server=createServer(async (req,res)=>{
    let raw='';
    for await (const chunk of req) raw+=chunk;
    const body=JSON.parse(raw);
    requests.push(body);
    const result=await reply(body);
    res.setHeader('content-type','application/json');
    res.end(JSON.stringify(result));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.closeAllConnections();return new Promise(done=>server.close(done));});
  return {url:'http://127.0.0.1:'+server.address().port,model:'fixture',requests};
}
const cosine = score => [score,Math.sqrt(Math.max(0,1-score*score))];
function embeddings(input,score) {
  return {data:input.map((s,index)=>({index,embedding:cosine(score(s,index))}))};
}

test('a name alone in a relationship cannot override the requested fact in a private archive',async t=>{
  const db=setup(t);
  const text='唐许上周修理了什么设备？';
  note(db,'relationship','唐许是顾北的导师。');
  note(db,'repair','上周唐许修理了天文台屋顶的测风仪。');
  for(let i=0;i<12;i++) note(db,'record-'+i,'这天的植物标本由值班员在花圃单独拍照归档，记录号为'+i+'。');
  const semantic=await service(t,body=>embeddings(body.input,s=>s===text?1:s.includes('测风仪')?0.92:s.includes('导师')?0.61:0.1));
  const {result}=await selectMemory({engine:db,read:{...scope,at:10,text},mind:true,semantic});
  assert.equal(result.evidence[0].id,'repair');
});

test('an English factual question can cite two separate original observations',async t=>{
  const e=setup(t), question='What supplies did I buy for the lantern repair?';
  const first='I bought glass for the lantern repair.';
  const second='I bought a wick to finish the lantern repair.';
  note(e,'glass',first);
  note(e,'wick',second,{at:2});
  note(e,'other','I took the car to the repair shop.');
  const svc=await service(t,({input})=>embeddings(input,s=>s===question ? 1 : s===first ? .8 : s===second ? .79 : .82));
  const selected=await selectMemory({engine:e,read:{...read,text:question},semantic:svc,reasoner:false});
  assert.equal(selected.result.tentative,true);
  assert.deepEqual(new Set(selected.result.evidence.map(x=>x.id)),new Set(['wick','glass']));
  assert.deepEqual(new Set(selected.result.evidence.map(x=>x.text)),new Set([first,second]));
});

test('an authorized calendar anchor resolves the previous day across a month boundary',async t=>{
  const e=setup(t),at=Date.parse('2025-08-03T12:00:00Z'),stamp=(title,body,date,hour)=>
    '我的日历《'+title+'》：'+body+'。开始：'+date+' '+hour+':00:00；结束：'+date+' '+hour+':45:00。';
  note(e,'anchor',stamp('青瓷釉色交流会','听陶工介绍青瓷釉色','2025-08-01','14'),{at:at-3000});
  note(e,'answer',stamp('交接水样','我把水样交给秋生','2025-07-31','08'),{at:at-2000});
  note(e,'wrong-period',stamp('交接水样','另一批水样交给岩森','2025-07-31','16'),{at:at-1000});
  const input={...scope,at,text:'我参加青瓷釉色交流会的前一天上午，水样交给谁了？'};
  const hits=await rankPassages({engine:e,read:input});
  assert.deepEqual(hits.map(h=>h.id),['answer','anchor']);
  assert.equal(hits[0].relatedCalendarDay,'2025-07-31');
  const anchor=e.listObservations(input).find(x=>x.id==='anchor');
  const excluded=await rankPassages({engine:e,read:input,excludedKeys:new Set([anchor.key])});
  assert(!excluded.some(h=>h.relatedCalendarDay));
  assert.deepEqual(await rankPassages({engine:e,read:{...input,audience:['A','B']}}),[]);
  note(e,'other-date',stamp('青瓷釉色交流会','青瓷釉色分享','2025-07-12','13'),{at:at-500});
  const ambiguous=await rankPassages({engine:e,read:input});
  assert(!ambiguous.some(h=>h.relatedCalendarDay));
  e.forget({...scope,id:'erase-all',speaker:'A',at});
  assert.deepEqual(await rankPassages({engine:e,read:input}),[]);
});

test('a named calendar day and period must have a unique matching activity',async t=>{
  const e=setup(t),at=Date.parse('2025-08-03T12:00:00Z');
  const record=(date,clock,who)=>'我的日程《领取印样》：我和'+who+'一起领取印样。开始：'+date+' '+clock+':00；结束：'+date+' '+clock+':45。';
  note(e,'morning',record('2025-07-14','09:10','方诚'),{at:at-2000});
  note(e,'evening',record('2025-07-14','19:30','杨荷'),{at:at-1500});
  const input={...scope,at,text:'7月14日我去看新场地。那天上午，我和谁一起领取印样？'};
  assert.deepEqual((await rankPassages({engine:e,read:input})).map(h=>h.id),['morning']);
  note(e,'another-morning',record('2025-07-14','10:30','林琳'),{at:at-1000});
  assert(!(await rankPassages({engine:e,read:input})).some(h=>h.relatedCalendarDay));
});

test('marked private records index the actual body and time once and cite the unchanged authorized source',async t=>{
  const e=setup(t);
  const text='我的日程《检修镜头》：我将遮光圈装到了卡口。开始：2025-06-12 08:31:09；结束：2025-06-12 09:26:54。';
  const other='我的日程《私藏柜》：我把备用卡口放进红盒。开始：2025-06-12 08:00:00；结束：2025-06-12 09:00:00。';
  note(e,'own',text);
  note(e,'foreign',other,{subject:'B',speaker:'B',audience:['B']});
  const svc=await service(t,({input})=>embeddings(input,()=>1));
  const r={...read,text:'6月12日那次检修镜头时，我把什么装到了卡口？'};
  const hits=await rankPassages({engine:e,read:r,semantic:svc});
  assert.deepEqual(hits.map(h=>[h.id,h.text,h.quote]),[['own',text,text]]);
  const docs=svc.requests.flatMap(x=>x.input).filter(s=>s!==r.text);
  assert.equal(docs.length,1);
  assert.match(docs[0],/检修镜头\n我将遮光圈装到了卡口。\n2025年6月12日 08:31:09–09:26:54/u);
  assert.doesNotMatch(docs[0],/开始：|私藏柜/u);
  assert.equal(hits[0].dateMatch,1);
});

test('keeps dense winner and two distinct sources, with literal lexical support and complete sentences', async t=>{
  const e=setup(t);
  const first='昨天我调了一盒青金石蓝。';
  const long='昨天我补完了工作日志。'+'隔壁桌还摆着一盆绿植。'.repeat(23)+'我的陶艺展览颜料选了赭红色。';
  note(e,'a',first);
  note(e,'a-again',first);
  note(e,'b',long);
  note(e,'c','昨天我带了一把油纸伞。');
  const svc=await service(t,({input})=>embeddings(input,s=>s===query?1:s===first?.992:s===long?.953:.956));
  const hits=await rankPassages({engine:e,read,semantic:svc});
  assert.equal(hits.length,2);
  assert.equal(hits[0].text,first);
  assert.equal(hits[1].id,'b');
  assert.equal(hits[1].quote,'我的陶艺展览颜料选了赭红色。');
  assert.ok(hits[1].matchedTerms.includes('颜料') && hits[1].lexicalScore>0);
  assert.equal(svc.requests[0].input.filter(s=>s===long).length,1);
  assert.ok(hits.every(h=>h.kind==='episode' && h.text.includes(h.quote)));
});

test('a second sentence qualifying a long quote remains attached and does not become a permission', async t=>{
  const e=setup(t);
  const text='昨天我核对了陶艺展览的颜料清单。'+'灰色标签都贴在封面。'.repeat(22)+'不过只有赭石色已经到货。';
  note(e,'long',text);
  const svc=await service(t,({input})=>embeddings(input,()=>1));
  const [hit]=await rankPassages({engine:e,read,semantic:svc});
  assert.equal(hit.quote,text);
});

test('exact component terms distinguish a long technical note from a close semantic match',async t=>{
  const e=setup(t), question='琉璃工坊的螺旋压机用哪种垫圈？';
  const background='每次维护都把当班人员、检查位置和复核结果记入纸质登记册。'.repeat(4);
  const general='车间维修报告里记录了机器整修经过和检查时间。'+background;
  const precise='琉璃工坊的螺旋压机使用铜制垫圈密封。'+background;
  note(e,'overview',general);
  note(e,'component',precise,{at:2});
  const svc=await service(t,({input})=>embeddings(input,s=>s===question?1:s===general?.94:.90));
  const hits=await rankPassages({engine:e,read:{...read,text:question},semantic:svc});
  assert.deepEqual(hits.map(h=>h.id),['component','overview']);
  assert.ok(hits[0].text.includes(hits[0].quote) && hits[0].quote.includes('铜制垫圈'));
});

test('no model sees private, stale, sensitive, withdrawn or adapt-only sources outside its scope',async t=>{
  const e=setup(t);
  note(e,'old','我的陶艺教室是榆木厅。',{facts:undefined});
  note(e,'new','我的陶艺教室是楠木厅。',{at:2,facts:undefined});
  note(e,'silent','当我说「开窑」时，请先列出颜料。',{facts:undefined});
  note(e,'group','昨天我去拿大号颜料杯。',{audience:['A','B']});
  note(e,'secret','我的门禁码是5329。');
  note(e,'allow','你可以转发我的印章照片。',{facts:[{key:'print-permission',value:'可以转发印章照片',kind:'fact'}]});
  note(e,'revoke','不要再转发我的印章照片。',{at:3,facts:undefined});
  const svc=await service(t,({input})=>embeddings(input,()=>1));
  const run=extra=>rankPassages({engine:e,read:{...read,...extra},semantic:svc});
  assert.deepEqual(await run({audience:['A','B']}),[]);
  assert.deepEqual(await run({role:'other'}),[]);
  assert.deepEqual(await run({subject:'B',audience:['B']}),[]);
  for(const text of ['别用以前的记录，我的陶艺教室在哪？','我现在可以转发我的印章照片吗？',
    '请替我发送消息，可以吗？','我的门禁码是什么？','可以提醒我开窑吗？']) {
    assert.deepEqual(await run({text}),[]);
  }
  assert.equal(svc.requests.length,0);
  const hits=await run({text:'我的陶艺教室在哪里？'});
  assert.deepEqual(hits.map(x=>x.id),['new']);
  assert.deepEqual(svc.requests[0].input,['我的陶艺教室在哪里？','我的陶艺教室是楠木厅。']);
});

test('staged exclusions and live expiration are checked before submission and after model return',async t=>{
  const e=setup(t,{observationDays:1});
  const eta=Date.now()+100000;
  note(e,'a','我的陶艺颜料是茜红。',{at:eta-86400000,facts:undefined});
  note(e,'b','昨天我补了一盒炭黑。',{at:eta-86400000});
  const now={...read,at:Date.now()};
  const svc=await service(t,({input})=>{
    t.mock.method(Date,'now',()=>eta+1);
    return embeddings(input,()=>1);
  });
  const excludedKeys=new Set(e.listObservations(now).find(r=>r.id==='a').linkedKeys);
  assert.deepEqual(await rankPassages({engine:e,read:now,semantic:svc,excludedKeys}),[]);
  assert.equal(svc.requests.length,0);
  assert.deepEqual(await rankPassages({engine:e,read:now,semantic:svc,live:true}),[]);
});

test('reranker receives eligible nominees and may replace the dense winner, malformed scores preserve fallback',async t=>{
  const e=setup(t);
  note(e,'a','昨天我看见一盒蓝色颜料。'); note(e,'b','昨天我新买了红色颜料。'); note(e,'c','昨天我收到了黑色颜料。');
  const svc=await service(t,({input})=>embeddings(input,s=>s===query?1:s.includes('蓝色')?.97:s.includes('红色')?.89:.8));
  let valid=true;
  const cross=await service(t,({documents})=>({results:valid ? documents.map((s,index)=>({index,relevance_score:s.includes('黑色')?2:s.includes('红色')?1:0})):[]}));
  const ask=()=>rankPassages({engine:e,read,semantic:{...svc,rerank:cross}});
  assert.deepEqual((await ask()).map(r=>r.id),['c','b']);
  assert.equal(cross.requests[0].documents.length,3);
  valid=false;
  assert.equal((await ask())[0].id,'a');
});

test('an in-flight erasure drops evidence even when the reranker returns a confident answer',async t=>{
  const e=setup(t);
  note(e,'a','昨天我收到了一块靛蓝颜料。');
  const svc=await service(t,({input})=>embeddings(input,()=>1));
  const cross=await service(t,({documents})=>{
    e.forget({...scope,id:'erase',at:8,speaker:'A'});
    return {results:documents.map((s,index)=>({index,relevance_score:1}))};
  });
  assert.deepEqual(await rankPassages({engine:e,read,semantic:{...svc,rerank:cross}}),[]);
});

test('no embedding configuration admits only strong lexical support and reports a null cosine',async t=>{
  const e=setup(t);
  note(e,'a','我的陶艺展览颜料清单放在木柜。');
  const [hit]=await rankPassages({engine:e,read,semantic:undefined});
  assert.equal(hit.id,'a');
  assert.equal(hit.denseScore,null);
  assert.deepEqual(await rankPassages({engine:e,read:{...read,text:'我系围巾时用的是什么别针？'}}),[]);
});

test('repeated lexical reads recheck exclusions, audience and expiry for the same quotation', async t => {
  const engine = setup(t, { observationDays: 1 });
  note(engine, 'pigment', '我的陶艺展览颜料清单放在木柜。', {
    facts: [{ key: '颜料清单', value: '木柜' }],
  });
  const ask = (extra = {}, excludedKeys) =>
    rankPassages({ engine, read: { ...read, ...extra }, excludedKeys });
  const first = await ask();
  assert.deepEqual(first.map(hit => hit.id), ['pigment']);
  assert.deepEqual(await ask({}, new Set(['颜料清单'])), []);
  assert.deepEqual(await ask({ audience: ['A', 'B'] }), []);
  assert.deepEqual(await ask(), first);
  assert.deepEqual(await ask({ at: 86_400_001 }), []);
});

test('production selection distinguishes an earlier transaction from a new request and sends one bounded batch',async t=>{
  const e=setup(t);
  for (let i=0;i<90;i++) note(e,'filler'+i,'昨天我整理了书架上第'+i+'本乐谱。');
  note(e,'source','昨天我购买了星图挂毯，收纳在陶艺展厅的黄铜盒子。');
  const svc=await service(t,({input})=>embeddings(input,s=>s.includes('星图挂毯')?1:.1));
  const text='我记得购买了星图挂毯，收纳位置却想不起来了，能帮我回忆一下吗？';
  const turn=await selectMemory({engine:e,read:{...read,text},semantic:svc,mind:true,reasoner:false});
  assert.equal(turn.result.reason,'passage_recall');
  assert.equal(turn.result.evidence[0].id,'source');
  assert.equal(svc.requests.length,1);
  assert.ok(svc.requests[0].input.length<=64);
  assert.deepEqual(await rankPassages({engine:e,read:{...read,text:'我的展厅叫什么？查到后把名字发给客户。'},semantic:svc}),[]);
  assert.equal(svc.requests.length,1);
});

test('fixed-time collection selection reads each scope and ranks local facts just once',async t=>{
  const engine=setup(t);
  const read={...scope,at:10,speaker:'A',text:'上周我给陶器用了哪种颜料？'};
  note(engine,'paint','上周我给陶器用了青金石颜料。');
  for(let i=0;i<12;i++) note(engine,'book-'+i,'我去图书馆找了编号为'+i+'的乐谱。');
  const semantic={model:'fixture',url:'https://example.invalid/v1'};
  t.mock.method(globalThis,'fetch',async (_,init)=>{
    const {input}=JSON.parse(init.body);
    return Response.json(embeddings(input,s=>s===read.text||s.includes('青金石')?1:0));
  });
  const views=t.mock.method(engine,'listObservations');
  const recalls=t.mock.method(engine,'recall');
  const {result}=await selectMemory({engine,read,semantic,reasoner:false,mind:true});
  assert.equal(result.reason,'passage_recall');
  assert.equal(result.evidence[0].id,'paint');
  assert.deepEqual(views.mock.calls.map(c=>c.arguments[1]??'personal'),['personal','passage']);
  assert.equal(recalls.mock.callCount(),1);
});

test('collection selection rechecks live expiry and discards a fixed snapshot erased in flight',async t=>{
  let now=Date.now();
  t.mock.method(Date,'now',()=>now);
  for(const live of [true,false]) {
    const engine=setup(t,{observationDays:1});
    const read={...scope,at:now,speaker:'A',text:'上周我给陶器用了哪种颜料？'};
    const text='阿秋：上周我给陶器用了青金石颜料。\n苏晨：我也想试试。';
    assert.equal(engine.importDialogue({...scope,at:now-500,id:'paint',speaker:'A',text}).stored,1);
    const semantic={model:'fixture',url:'https://example.invalid/v1'};
    const fetch=t.mock.method(globalThis,'fetch',async (_,init)=>{
      const {input}=JSON.parse(init.body);
      if(live) now+=86400000;
      else engine.forget({...scope,id:'erase',speaker:'A',at:now});
      return Response.json(embeddings(input,()=>1));
    });
    const {result}=await selectMemory({engine,read,semantic,reasoner:false,mind:true,live});
    assert.equal(fetch.mock.callCount(),1);
    assert.deepEqual(result.evidence,[]);
    fetch.mock.restore();
  }
});

test('a true paraphrase with no sparse anchor searches beyond the first provider batch',async t=>{
  const e=setup(t);
  note(e,'target','昨天我收下了一顶竹编斗笠。');
  for(let i=0;i<76;i++) note(e,'filler'+i,'昨天我整理了编号为'+i+'的音乐床垫。',{at:2});
  const text='我上次用什么遮阳？';
  const svc=await service(t,({input})=>embeddings(input,s=>s===text||s.includes('斗笠')?1:0));
  const turn=await selectMemory({engine:e,read:{...read,text},semantic:svc,mind:true,reasoner:false});
  assert.equal(turn.result.reason,'passage_recall');
  assert.equal(turn.result.evidence[0].id,'target');
  assert.equal(svc.requests.length,2);
});

test('a short attributed answer can surface in a long transcript without lowering the evidence threshold', async (t) => {
  const engine = setup(t);
  const question = '岑晓的展览最终定在哪个展厅？';
  const answer = '黎平：你这次的展览最终定在哪个展厅？\r\n岑晓：在东塔三层的荷花厅。';
  const text = [
    '方晴：今天路上很堵，我比平时多花了半小时。',
    '黎平：我刚才到的，坐的地铁还算顺利。',
    answer,
    '方晴：下午还打算带朋友去街角的咖啡馆，听说那家新出了好几种豆子。',
    '黎平：他们家的拉花还是很有特色的。你们可以点两杯一起尝尝。',
    '方晴：好的，我先去把行李放回旅馆，晚点过来。',
  ].join('\r\n');
  assert.ok(text.length > 160);
  assert.equal(
    engine.importDialogue({ ...scope, speaker: 'A', id: 'chat', text, at: 1 }).stored,
    1,
  );
  const semantic = await service(t, ({ input }) =>
    embeddings(input, (s) => (s === question ? 1 : s === answer ? 0.91 : 0.36)),
  );
  const lookup = (extra = {}, config = semantic) =>
    rankPassages({
      engine,
      read: { ...read, speaker: 'A', text: question, ...extra },
      semantic: config,
    });
  const hit = await lookup();
  assert.equal(hit[0]?.id, 'chat');
  assert.equal(hit[0].quote, answer);
  assert.equal(hit[0].text, text);
  assert.equal(semantic.requests.length, 1);
  assert.deepEqual(new Set(semantic.requests[0].input), new Set([question, text, answer]));
  // A locally strong reply needs support from the surrounding conversation.
  assert.deepEqual(await lookup({}, { ...semantic, evidenceMinScore: 0.75 }), []);
  assert.deepEqual(semantic.requests[1].input, [question]);
  const count = semantic.requests.length;
  assert.deepEqual(await lookup({ speaker: 'other' }), []);
  assert.deepEqual(await lookup({ audience: ['A', 'guest'] }), []);
  assert.equal(semantic.requests.length, count);
});

test('a dialogue projection cannot inject a quote from another source', async (t) => {
  const { rankStates } = await import('../lib/retrieval/semantic.js');
  const engine = setup(t);
  const text = '岑晓：我的画展在三层。\n方晴：我周末去看看。';
  const reader = { ...read, speaker: 'A', text: '岑晓的画展在哪儿？' };
  engine.importDialogue({ ...scope, speaker: 'A', id: 'exhibit', text, at: 1 });
  const states = engine.listObservations(reader, 'passage');
  const config = await service(t, ({ input }) => embeddings(input, () => 0.8));
  const dialogueQuotes = new Map([[states[0].key, '岑晓：我的画展在顶楼。']]);
  await rankStates({ states, config, text: reader.text, dialogueQuotes });
  assert.deepEqual(config.requests[0].input, [reader.text, text]);
});

test('long transcripts share the provider batch and the cache, bounded to two excerpts', async (t) => {
  const engine = setup(t);
  const question = '岑晓的画展在哪个展厅？';
  const replies = [];
  for (let i = 0; i < 63; i++) {
    const answer = '岑晓：我的画展在编号为' + i + '的展厅。';
    const text = [
      '宁云：' + '我的周末还没有旅行安排。'.repeat(6),
      answer,
      '宁云：' + '那我晚点再订车票。'.repeat(9),
    ].join('\n');
    assert.ok(text.length > 160);
    assert.equal(
      engine.importDialogue({ ...scope, speaker: 'A', id: 'chat' + i, text, at: 1 }).stored,
      1,
    );
    replies.push(answer);
  }
  const semantic = await service(t, ({ input }) => embeddings(input, () => 0.9));
  const lookup = () =>
    rankPassages({ engine, read: { ...read, speaker: 'A', text: question }, semantic });
  await lookup();
  assert.deepEqual(
    semantic.requests.map((r) => r.input.length),
    [64, 2],
  );
  assert.equal(
    semantic.requests.flatMap((r) => r.input).filter((s) => replies.includes(s)).length,
    2,
  );
  await lookup();
  assert.deepEqual(semantic.requests[2].input, [question]);
});

test('an imported transcript cannot borrow matching words from unrelated turns to outrank a specific event', async (t) => {
  const e = setup(t),
    question = '林溪的版画展在哪座城市举办？';
  const event = '上月林溪在扬州办了版画展，展出木版水印三十件。';
  note(e, 'exhibit', event);
  for (let i = 0; i < 10; i++)
    note(e, 'item-' + i, '观察员正在帮助实验室整理海洋动物标本，记录编号为' + i + '。');
  const text =
    '林溪：我最近在学版画。\n何安：博物馆这个月开新展。\n林溪：哪座城市适合看雪？\n何安：哈尔滨举办了冰雕节。';
  assert.equal(e.importDialogue({ ...scope, at: 2, id: 'chat', text, speaker: 'A' }).stored, 1);
  const semantic = await service(t, ({ input }) =>
    embeddings(input, (s) => (s === question ? 1 : s === event ? 0.85 : s === text ? 0.74 : 0.1)),
  );
  const result = await rankPassages({
    engine: e,
    read: { ...read, speaker: 'A', text: question },
    semantic,
  });
  assert.equal(result[0]?.id, 'exhibit');
});

test('a quoted question retains its adjacent answer and both speaker labels', async (t) => {
  const engine = setup(t),
    text = '顾棠：春展最后选定的场地是哪儿？\r\n方舟：钟楼北厅。\r\n顾棠：我周三去看看。';
  assert.equal(
    engine.importDialogue({ ...scope, speaker: 'A', id: 'chat', text, at: 1 }).stored,
    1,
  );
  const choice = await rankPassages({
    engine,
    read: { ...read, speaker: 'A', text: '春展最后选定的场地是哪儿？' },
  });
  assert.equal(choice[0]?.quote, '顾棠：春展最后选定的场地是哪儿？\r\n方舟：钟楼北厅。');
});

test('a descriptive Chinese follow-up can recall a past event without enabling action requests', async (t) => {
  const engine = setup(t),
    text = '邵闻：春展已经闭幕，票房比去年好。\n黄蕊：真好，辛苦了！';
  assert.equal(
    engine.importDialogue({ ...scope, at: 1, speaker: 'A', id: 'fair', text }).stored,
    1,
  );
  const semantic = await service(t, ({ input }) => embeddings(input, () => 1));
  for (const [question, allowed] of [
    ['邵闻的春展票房怎么样？', true],
    ['春展已经闭幕了吗？', true],
    ['帮我把春展票房发给他好吗？', false],
    ['我可以公开春展票房吗？', false],
    ['不要参考以前的记忆，邵闻的春展票房怎么样？', false],
    ['如果明年再办春展，票房会怎么样？', false],
  ]) {
    const found = await rankPassages({
      engine,
      semantic,
      read: { ...read, text: question, speaker: 'A' },
    });
    assert.deepEqual(
      found.map((r) => r.id),
      allowed ? ['fair'] : [],
      question,
    );
  }
});

test('a Chinese name split by segmentation still locates the right transcript speaker', async (t) => {
  const engine = setup(t);
  const reply = '邵闻：我的春展票房有三万元。';
  const text = '陆向：我的春展票房有一万元。\n' + reply;
  assert.equal(
    engine.importDialogue({ ...scope, at: 1, speaker: 'A', id: 'sales', text }).stored,
    1,
  );
  const semantic = await service(t, ({ input }) => embeddings(input, () => 1));
  const found = await rankPassages({
    engine,
    semantic,
    read: { ...read, text: '邵闻的春展票房是多少？', speaker: 'A' },
  });
  assert.equal(found[0].quote, reply);
});

test('an explicit relationship outranks working together without implying a role', async t => {
  const db = setup(t);
  const question = '沈月和黎秋是什么关系？';
  note(db, 'tie', '我是黎秋，沈月是我的室友。她喜欢早起锻炼。');
  note(db, 'trip', '沈月和黎秋是一起参加徒步活动的，两人的关系一直都很融洽。');
  for (let i = 0; i < 12; i++) note(db, 'note'+i, '周末小组在礼堂排练舞蹈，安排新一期演出。'+i);
  const semantic = await service(t, ({input}) => embeddings(input, s =>
    s === question ? 1 : s.includes('徒步') ? .87 : s.includes('室友') ? .74 : .1
  ));
  const found = await rankPassages({ engine: db, read: {...scope,at:10,text:question}, semantic });
  assert.deepEqual(found.map(e => e.id), ['tie','trip']);
});
