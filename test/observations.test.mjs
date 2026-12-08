import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {MemoryEngine,isConversationSource} from '../lib/memory/engine.js';
import {rankStates} from '../lib/retrieval/semantic.js';
import {selectMemory} from '../lib/retrieval/selection.js';

const day=86_400_000;
const scope={role:'curator',subject:'P',audience:['P']};
const read=(at,text='',extra={})=>({...scope,at,text,...extra});
const write=(e,id,at,text,extra={})=>e.write({...read(at,text),id,speaker:'P',captureEpisodes:'conversation',...extra});
function store(t,options) {
  const e=new MemoryEngine(':memory:',options);
  t.after(()=>e.close());
  return e;
}

test('private quotes have a separate lifespan and bound, including structured sources', t=>{
  const e=store(t,{observationDays:80,observationLimit:2});
  write(e,'binder',0,'My bindery is Halcyon Press.');
  write(e,'clay',day,'昨天我烧了一只陶碗。');
  const lookup=at=>e.listObservations(read(at)).map(s=>s.id);
  assert.deepEqual(lookup(40*day),['clay','binder']);
  assert.deepEqual(e.listStates(read(40*day)).map(s=>s.key),['bindery']);
  write(e,'later',50*day,'窗外的栀子已经开了。');
  assert.deepEqual(lookup(51*day),['later','clay']);
  assert.deepEqual(lookup(90*day),['later']);
  assert.deepEqual(e.listObservations(read(90*day,'',{asOf:10*day})),[]);
  assert.throws(()=>new MemoryEngine(':memory:',{observationDays:-1}),RangeError);
});

test('candidate scope, versions, replay and erasure apply to whole source before embedding', t=>{
  const e=store(t);
  write(e,'a',1,'我的寄件站是银杏路。');
  write(e,'b',2,'我的寄件站是白桦路。');
  write(e,'silent',3,'当我说「窗花」时，请先列要点。');
  write(e,'withheld',4,'我在装订时，更喜欢从封底开始。',{facts:[]});
  write(e,'group',4,'窗台边放了一只黄水杯。',{audience:['P','Q']});
  write(e,'outsider',5,'窗台边放了一束满天星。',{speaker:'Q'});
  write(e,'declined',6,'纸盒里面放着丝带。',{captureEpisodes:undefined});
  const ids=(text='',extra={})=>e.listObservations(read(10,text,extra)).map(s=>s.id);
  assert.deepEqual(ids(),['b']);
  assert.deepEqual(ids('更改之前的寄件站叫什么？'),['a']);
  assert.deepEqual(ids('',{audience:['P','Q']}),[]);
  assert.deepEqual(ids('',{role:'archiver'}),[]);
  assert.deepEqual(ids('',{subject:'Q',audience:['Q']}),[]);
  e.forget({...scope,id:'erase',speaker:'P',at:10,key:'寄件站'});
  assert.deepEqual(ids(),[]);
  assert.equal(write(e,'a',1,'我的寄件站是银杏路。').duplicate,true);
  assert.equal(write(e,'delayed',1,'纸盒上缠着两圈白丝带。').stored,0);
});

test('v0.2 states survive opening and do not implicitly acquire private history consent',t=>{
  const dir=mkdtempSync(join(tmpdir(),'mind-obs-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,'db.sqlite'),old=new DatabaseSync(path);
  old.exec(`CREATE TABLE mem_states (
    role TEXT, subject TEXT, id TEXT, key TEXT, recorded INTEGER, effective INTEGER, until_at INTEGER,
    audience TEXT, kind TEXT, mode TEXT, cue TEXT, value TEXT, quote TEXT, PRIMARY KEY(role,subject,id,key))`);
  old.prepare('INSERT INTO mem_states VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run('curator','P','legacy','editor',1,1,null,
    '["P"]','fact','explicit','editor','Foliate','My editor is Foliate.');
  old.close();
  const e=new MemoryEngine(path);
  try {
    assert.equal(e.recall(read(3,'my editor?')).value,'Foliate');
    assert.deepEqual(e.listObservations(read(3)),[]);
  } finally {e.close();}
});

test('compound statements and contextual questions are quotable; credentials and imported logs are not',()=>{
  for (const s of ['我到剧场时门口已经落锁。请帮我记下这个时间。',
    '如果不去排演，我之前领的借用证还能留几天？']) {
    assert.equal(isConversationSource(s),true,s);
  }
  for (const s of ['我的门禁码是123456。','旧密码123456作废；现在在大厅取件。','上次的口令：123456。',
    '旧密码已经作废；今后统一在大厅取件。','转发如下：我到剧场时门口已落锁。','请把内容发给同事。']) assert.equal(isConversationSource(s),false,s);
});

test('private dated journals retain exact paragraphs and continue to exclude sensitive numbers and imported dialog',t=>{
  const e=store(t);
  const good=['我的装帧记录是 2024-02-29 拜访了造纸坊。',
    '我的印刷练习（2026-03-18）\n排字时，我把样张放进灰夹子里。',
    '我的巡查记于 2026-03-18T09:30:00Z。'];
  for (const [i,text] of good.entries()) {
    assert.ok(isConversationSource(text),text);
    write(e,'journal-'+i,10+i,text);
  }
  assert.deepEqual(new Set(e.listObservations(read(14)).map(r=>r.value)),new Set(good));
  for (const text of ['我的编号是 2024-02-30。','我的备用号码 2024-02-29。','我的口令是 2024-02-29。',
    '我的记录在 2024-02-29，联络人是 138 0013 8000。','我记下了 +44-2024-02-29。',
    '我的笔记在这里。\nUser: 我提出修改。','我的笔记在这里。\n外部工具输出','我的笔记在这里。\n我查到验证码是 807114。']) {
    assert.equal(isConversationSource(text),false,text);
  }
});

test('legacy fields derived from calendar wrappers cannot hide other original entries or shadow manual values',t=>{
  const e=store(t), key='日历《';
  write(e,'manual',1,'记忆设置 日历《 = 用户定义',{facts:[{key,value:'用户定义'}]});
  const entries=['叫车去车站','叫朋友喝茶'].map(title=>
    '我的日历《'+title+'》：留下行程记录。开始：2026-03-17 09:00:00；结束：2026-03-17 10:00:00。');
  for(const [i,text] of entries.entries()){
    assert.equal(e.extractFacts({...read(2+i,text)}).length,0);
    // Legacy callers had already extracted a key out of the containing title.
    write(e,'old-'+i,2+i,text,{facts:[{key,value:i?'朋友喝茶':'车去车站'}]});
  }
  assert.ok(entries.every(s=>e.listObservations(read(6)).some(row=>row.value===s && !row.linkedKeys.includes(key))));
  assert.equal(e.recall({...read(6,key),selection:{keys:[key]}}).value,'用户定义');
  e.forget({...read(7),speaker:'P',id:'wipe'});
  assert.deepEqual(e.listObservations(read(8)),[]);
});

test('a standalone fact before a follow-up question keeps the literal claim and the complete archive',t=>{
  const e=store(t);
  const source='我的验票处是海棠亭。你知道该带哪份材料吗？';
  write(e,'two-clauses',1,source);
  const hit=e.recall(read(2,'我的验票处是哪里？'));
  assert.equal(hit.value,'海棠亭');
  assert.equal(hit.evidence[0].text,'我的验票处是海棠亭。');
  assert.deepEqual(e.listObservations(read(2)).map(s=>s.value),[source]);
});

test('unprefixed source embeddings are tentative only, and deletion midstream invalidates the result',async t=>{
  const e=store(t),source='院子里的窑炉冒出一阵蓝烟。';
  write(e,'kiln',1,source);
  let onRequest;
  const payloads=[];
  const server=createServer(async(req,res)=>{
    let body=''; for await(const chunk of req) body+=chunk;
    const {input}=JSON.parse(body); payloads.push(input); onRequest?.();
    res.end(JSON.stringify({data:input.map((_,index)=>({index,embedding:index?[0.64,0.77]:[1,0]}))}));
  });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});
  const semantic={url:'http://127.0.0.1:'+server.address().port+'/v1',model:'fixture'};
  const ask=async text=>(await selectMemory({engine:e,read:read(60*day,text),semantic,reasoner:false})).result;
  const hit=await ask('窑炉旁边发生了什么？');
  assert.equal(hit.tentative,true); assert.equal(hit.value,null); assert.equal(hit.evidence[0].text,source);
  assert.deepEqual(payloads[0].slice(1),[source]);
  assert.equal((await ask('不要参考历史，窑炉旁边发生了什么？')).action,'skip');
  assert.equal((await ask('运行通风系统')).action,'skip');
  const snapshot=e.listObservations(read(60*day));
  onRequest=()=>e.forget({...scope,speaker:'P',id:'forget',at:60*day});
  assert.equal(await rankStates({states:snapshot,text:'窑炉',config:semantic}),null);
  assert.deepEqual(e.listObservations(read(60*day)),[]);
});

test('a newer explicit same-subject revision can supersede the nearest quote only on a current question',async t=>{
  const e=store(t);
  const original='木工讲座原定在山茶苑。',other='妹妹的木工讲座改到了北塔。',revised='场馆确认，木工讲座换到红枫阁。';
  write(e,'first',1,original,{facts:[]});
  write(e,'sibling',2,other,{facts:[]});
  write(e,'final',3,revised,{facts:[]});
  const server=createServer(async(req,res)=>{
    let body='';for await(const chunk of req) body+=chunk;
    const {input}=JSON.parse(body);
    res.end(JSON.stringify({data:input.map((v,index)=>{
      const sim=v===original?0.81:v===other?0.75:v===revised?0.63:1;
      return {index,embedding:[sim,Math.sqrt(1-sim*sim)]};
    })}));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();return new Promise(done=>server.close(done));});
  const semantic={url:'http://127.0.0.1:'+server.address().port+'/v1', model:'fixture'};
  const ask=async text=>(await selectMemory({engine:e,read:read(60*day,text),reasoner:false,semantic})).result;
  assert.equal((await ask('木工讲座现在应该去哪个场馆？')).evidence[0].id,'final');
  assert.equal((await ask('以前木工讲座是订在哪里？')).evidence[0].id,'first');
});
