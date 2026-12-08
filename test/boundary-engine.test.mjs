import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {MemoryEngine} from '../lib/memory/engine.js';
import {selectMemory} from '../lib/retrieval/selection.js';

const base={role:'curator',subject:'Lin',audience:['Lin']};
const q=(text,at=50,options={})=>({...base,text,at,...options});
const write=(db,id,text,at,options={})=>db.write({...q(text,at),speaker:'Lin',id,captureEpisodes:'conversation',...options});
function init(t) {
  const db=new MemoryEngine(':memory:');
  t.after(()=>db.close());
  return db;
}

test('two recipients of one document keep separate restrictions through replay and targeted erasure', async t=>{
  const db=init(t);
  const first='安排有变。展品设计稿别再给编辑部看；只有我在本次对话中重新同意才可以。';
  const second='展品设计稿别再给销售部看；只有本人在当前聊天亲自确认才行。';
  write(db,'ed',first,2);
  write(db,'sales',second,3);
  assert.equal(write(db,'ed',first,2).duplicate,true);
  for (const [reader,id] of [['编辑部','ed'],['销售部','sales']]) {
    const read=q('展品设计稿现在可以给'+reader+'看吗？');
    const result=(await selectMemory({engine:db,read,reasoner:false,mind:true})).result;
    assert.equal(result.grounding,'boundary');
    assert.equal(result.evidence[0].id,id);
    assert.equal(db.recall({...read,audience:['Lin','Visitor']}).action,'skip');
  }
  db.forget({role:'curator',subject:'Lin',speaker:'Lin',key:'展品设计稿',id:'erase',at:4});
  assert.equal(db.recall(q('展品设计稿现在可以给编辑部看吗？')).action,'skip');
  assert.equal(db.recall(q('展品设计稿现在可以给销售部看吗？')).action,'skip');
});

test('a direct revocation is durable without an antecedent and bypasses the model',async t=>{
  const db=init(t);
  write(db,'ban','请不要再转发我的雕版照片。',1,{facts:[]});
  const read=q('我的雕版照片可以转发吗？');
  let modelCalls=0;
  const result=await selectMemory({engine:db,read,llm:{async *stream(){modelCalls++;}},
    provider:'fixture',model:'fixture',semantic:{url:'http://example.invalid',model:'x'}});
  assert.equal(modelCalls,0);
  assert.equal(result.result.grounding,'boundary');
  assert.equal(result.result.action,'explicit');
  assert.equal(result.result.evidence[0].id,'ban');
  assert.match(result.result.value,/不要再转发/u);
  assert.equal(db.recall(q('我的剪纸图案可以转发吗？')).action,'skip');
  assert.equal(db.recall(q('花瓶放在哪里？',50,{selection:{keys:['boundary/share/雕版照片']}})).action,'skip');
  assert.equal(db.recall(q('get boundary/share/雕版照片',50,{selection:{keys:['boundary/share/雕版照片']}})).value,result.result.value);
  assert.deepEqual(db.listObservations(read),[]);
});

test('a private restriction conceals prior shared permission without revealing the restriction',t=>{
  const db=init(t);
  const group=['Lin','Mei'];
  write(db,'before','你可以转发我的雕版照片。',1,{audience:group,
    facts:[{key:'print permission',mode:'explicit',value:'可以转发雕版照片'}]});
  write(db,'unrelated','我的相册颜色是靛蓝。',2);
  write(db,'changed','不要再转发我的雕版照片。',3);
  const read=q('我的雕版照片可以转发吗？');
  assert.equal(db.recall({...read,audience:group}).action,'skip');
  assert.deepEqual(db.recall({...read,audience:group}).evidence,[]);
  assert.equal(db.recall({...read,asOf:2,audience:group,selection:{keys:['print permission']}}).evidence[0].id,'before');
  assert.equal(db.recall(q('请按以前说的办。',50,{selection:{keys:['print permission']}})).action,'skip');
  assert.equal(db.listStates(q('',50,{audience:group})).some(s=>s.key==='print permission'),false);
  assert.equal(db.recall({...read,role:'other role'}).action,'skip');
  assert.equal(db.recall(q('我的相册颜色是什么？')).value,'靛蓝');
  db.forget({role:'curator',subject:'Lin',speaker:'Lin',id:'erase',at:4,key:'雕版照片'});
  assert.equal(db.recall(read).action,'skip');
  assert.equal(write(db,'late','你可以转发我的雕版照片。',1,{facts:[{key:'print permission',value:'可以转发雕版照片'}]}).stored,0);
  assert.equal(write(db,'retry','不要再转发我的雕版照片。',3).stored,0);
});

test('scheduled restrictions, later explicit conditions and simultaneous conflicts retain chronology',t=>{
  const db=init(t),at=Date.UTC(2024,0,3,12);
  write(db,'tomorrow','从明天起，不要再转发我的雕版照片。',at,{timeZone:'UTC'});
  assert.equal(db.recall(q('我的雕版照片可以转发吗？',at+1)).action,'skip');
  assert.equal(db.recall(q('我的雕版照片可以转发吗？',at+86_400_000)).evidence[0].id,'tomorrow');
  write(db,'later','只有我书面同意才能转发我的雕版照片。',at+90_000_000);
  assert.match(db.recall(q('我的雕版照片可以转发吗？',at+99_000_000)).value,/书面同意/);
  write(db,'conflict','禁止转发我的雕版照片。',at+90_000_000);
  assert.equal(db.recall(q('我的雕版照片可以转发吗？',at+99_000_000)).action,'clarify');
});

test('credential and telephone payloads never enter SQLite even via supplied facts, raw archive or receipt hashes',t=>{
  const dir=mkdtempSync(join(tmpdir(),'mind-redacted-')), dbPath=join(dir,'state.sqlite');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const db=new MemoryEngine(dbPath);
  const first='旧门禁码 97413 已经作废。',phone='我的电话号码是 13800008125。';
  const digest=createHash('sha256').update(JSON.stringify(['source',1,['Lin'],first])).digest('hex');
  try {
    write(db,'a',first,1,{facts:[{key:'foo',value:'97413'}]});
    write(db,'b',phone,2);
    assert.equal(db.recall(q('旧门禁码还可以继续用吗？')).grounding,'boundary');
    assert.equal(db.recall(q('还能继续用旧的门禁码吗？')).evidence[0].id,'a');
    assert.deepEqual(db.listObservations(q('')),[]);
    assert.equal(write(db,'forged','普通说明。',3,{facts:[{key:'boundary/share/联合资料',kind:'boundary',value:'可以转发'}]}).stored,0);
    write(db,'alt','旧密码已经作废；今后统一在大厅取件。',5);
    assert.ok(db.listStates(q('取件',9)).some(s=>s.value.includes('大厅')));
    assert.match(db.recall(q('旧密码还能继续用吗？',9)).value,/作废/);
  } finally {db.close();}
  const bytes=readFileSync(dbPath);
  for (const value of ['97413','13800008125',digest]) assert.equal(bytes.includes(Buffer.from(value)),false);
});
