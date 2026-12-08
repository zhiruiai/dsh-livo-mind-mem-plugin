import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { channel } from 'node:diagnostics_channel';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { apply } from '../lib/harness/plugin.js';

const worker=new URL('../bench/reliability/worker.mjs',import.meta.url);
const scope={role:'studio',subject:'author',speaker:'author',audience:['author']};
function workspace(t) {
  const dir=mkdtempSync(join(tmpdir(),'mindmem-reliability-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return join(dir,'memory.db');
}
function save(db,id,at,key,value,owner=scope) {
  return db.write({...owner,id,at,text:`My ${key} is ${value}.`,facts:[{key,value}]});
}
function read(db,key,owner=scope) {
  return db.recall({...owner,at:100,text:`winter lookup ${key}`,selection:{keys:[key]}}).value;
}
function processGroup(t,file,modes) {
  return modes.map((mode,i)=>{
    const child=fork(worker,[file,mode,String(i)],{stdio:['ignore','ignore','inherit','ipc'],execArgv:[]});
    const exited=once(child,'exit');
    t.after(async()=>{if(child.exitCode===null && child.signalCode===null) child.kill('SIGKILL');await exited;});
    const message=(phase)=>new Promise((resolve,reject)=>{
      const stop=()=>{child.off('message',got);child.off('exit',early);};
      const early=(code,signal)=>{stop();reject(new Error(`worker exited before ${phase}: ${code} ${signal}`));};
      const got=(m)=>{
        if (m.phase==='error') { stop();reject(new Error(m.message)); }
        else if(m.phase===phase) {stop();resolve(m);}
      };
      child.on('message',got);
      child.once('exit',early);
    });
    return {child,ready:message('ready'),message,exited};
  });
}
async function race(group) {
  await Promise.all(group.map(w=>w.ready));
  const results=group.map(w=>w.message('done'));
  group.forEach(w=>w.child.send('start'));
  const output=await Promise.all(results);
  await Promise.all(group.map(w=>w.exited));
  return output;
}
test('four OS writers commit unique events once and reject conflicting replay', {timeout:30_000},async t=>{
  const file=workspace(t);
  const group=processGroup(t,file,Array(4).fill('concurrent'));
  const outputs=await race(group);
  assert.equal(outputs.reduce((a,r)=>a+r.shared.stored,0),1);
  assert.equal(outputs.filter(r=>r.shared.duplicate).length,3);
  assert.equal(outputs.reduce((a,r)=>a+r.collision,0),1);
  assert.equal(outputs.reduce((a,r)=>a+r.stored,0),48);
  const sql=new DatabaseSync(file);
  try {
    assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM mem_states').get().n,50);
    assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM mem_receipts').get().n,50);
    assert.equal(sql.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  } finally {sql.close();}
});
test('hard termination before COMMIT permits a retry after reopen without a ghost receipt', {timeout:30_000},async t=>{
  const file=workspace(t);
  const initial=new MemoryEngine(file);
  save(initial,'before',1,'binding','copper');initial.close();
  const [w]=processGroup(t,file,['crash']);
  await w.ready;
  const stopped=w.message('before-commit');
  w.child.send('start');await stopped;
  w.child.kill('SIGKILL');await w.exited;
  const sql=new DatabaseSync(file);
  try {
    assert.equal(sql.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
    assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM mem_receipts WHERE id='interrupted'").get().n,0);
    assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM mem_states WHERE id='interrupted'").get().n,0);
  } finally {sql.close();}
  const reopened=new MemoryEngine(file);
  try {
    assert.equal(read(reopened,'binding'),'copper');
    assert.equal(save(reopened,'interrupted',20,'folio','juniper').stored,1);
    assert.equal(read(reopened,'folio'),'juniper');
  } finally {reopened.close();}
});
test('death after COMMIT but before acknowledgement makes delivery on reopen a duplicate', {timeout:30_000},async t=>{
  const file=workspace(t),[w]=processGroup(t,file,['crash-after']);
  await w.ready;
  const stopped=w.message('after-commit');
  w.child.send('start');await stopped;
  w.child.kill('SIGKILL');await w.exited;
  const reopened=new MemoryEngine(file);
  try {
    assert.equal(save(reopened,'interrupted',20,'folio','juniper').duplicate,true);
    assert.equal(read(reopened,'folio'),'juniper');
  } finally {reopened.close();}
});
test('delayed writes cannot revive a forgotten field in another scope; other principals survive', {timeout:30_000},async t=>{
  const file=workspace(t);
  const otherPerson={...scope,subject:'editor',speaker:'editor',audience:['editor']};
  const otherRole={...scope,role:'atelier'};
  const initial=new MemoryEngine(file);
  for(const owner of [scope,otherPerson,otherRole]) save(initial,'same-id',5,'scope/winter/shelf','reed',owner);
  save(initial,'independent',4,'binder','ribbon');initial.close();
  await race(processGroup(t,file,['erase','late']));
  const db=new MemoryEngine(file);
  try {
    assert.equal(read(db,'scope/winter/shelf'),null);
    assert.equal(save(db,'late-again',59,'scope/winter/shelf','felt').stored,0);
    assert.equal(read(db,'scope/winter/shelf',otherPerson),'reed');
    assert.equal(read(db,'scope/winter/shelf',otherRole),'reed');
    assert.equal(read(db,'binder'),'ribbon');
    assert.equal(save(db,'new',61,'scope/winter/shelf','linen').stored,1);
    assert.equal(read(db,'scope/winter/shelf'),'linen');
    assert.equal(read(db,'scope/winter/shelf',{...scope,audience:['author','visitor']}),null);
    save(db,'base',70,'shelf','cotton');
    save(db,'sibling',70,'scope/summer/shelf','silk');
    db.forget({...scope,id:'local-only',at:80,key:'scope/winter/shelf'});
    assert.equal(read(db,'scope/winter/shelf'),null);
    assert.equal(db.recall({...scope,at:100,text:'summer shelf',selection:{keys:['scope/summer/shelf']}}).value,'silk');
    assert.equal(db.recall({...scope,at:100,text:'general shelf',selection:{keys:['shelf']}}).value,'cotton');
  } finally {db.close();}
});
test('schema migration assigns one stable identity to an old database', t=>{
  const file=workspace(t);
  const sql=new DatabaseSync(file);
  sql.exec('CREATE TABLE mem_receipts (role TEXT, subject TEXT, id TEXT, digest TEXT, PRIMARY KEY(role,subject,id))');
  try {
    new MemoryEngine(file).close();
    const stored=()=>sql.prepare('SELECT store_id FROM mem_store_identity WHERE slot=1').get().store_id;
    const id=stored();assert.match(id,/^[0-9a-f]{32}$/u);
    new MemoryEngine(file).close();assert.equal(stored(),id);
    const second=file+'.other';
    new MemoryEngine(second).close();
    const separate=new DatabaseSync(second);
    try {assert.notEqual(separate.prepare('SELECT store_id FROM mem_store_identity').get().store_id,id);}
    finally {separate.close();}
  } finally {sql.close();}
});

test('the host retries a rolled-back source and slash command retries keep their first clock', async t=>{
  const file=workspace(t),events=new Map(),effects=[];
  const ctx={get:key=>key==='profileContext' ? {dir:process.cwd(),startedBundles:['@deepseek-ai/dsh-headless']} : undefined,
    on:(key,callback)=>events.set(key,callback),effect:init=>effects.push(init()),
    inject:(_,setup)=>setup({commands:{register:v=>events.set('command',v.handler)}})};
  apply(ctx,{dbPath:file,reasoner:false,mind:false});
  const agent={session:{id:'steady',header:{cwd:process.cwd()}}},signal=new AbortController().signal;
  const message={id:'single-admission',role:'user',source:{kind:'user'},content:[{type:'text',text:'memory set ribbon = poppy'}]};
  const event={type:'user/message',data:message,time:42};
  const sql=new DatabaseSync(file);
  const metrics=[],listener=m=>metrics.push(m);
  const diagnostics=channel('dsh-mind-mem.operation');
  diagnostics.subscribe(listener);
  try {
    await events.get('agent/pre-step')({agent,signal},async()=>({kind:'enter',messages:[message]}));
    sql.exec("CREATE TRIGGER simulated_failure AFTER INSERT ON mem_states BEGIN SELECT RAISE(ROLLBACK,'injected media failure');END");
    assert.throws(()=>events.get('session/event')(agent.session,event),/injected media failure/u);
    assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM mem_receipts').get().n,0);
    sql.exec('DROP TRIGGER simulated_failure');
    await events.get('agent/pre-step')({agent,signal},async()=>({kind:'enter',messages:[]}));
    assert.equal(sql.prepare('SELECT recorded FROM mem_states').get().recorded,42);
    events.get('session/event')(agent.session,event);
    events.get('session/event')(agent.session,event);
    assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM mem_states').get().n,1);
    const run=(commandId,rawInput)=>events.get('command')({agent,signal,commandId,rawInput});
    const originalNow=Date.now;
    try {
      let clock=100;
      Date.now=()=>clock++;
      assert.equal(run('repeat-cmd','set lamp = ochre').kind,'success');
      assert.equal(run('repeat-cmd','set lamp = ochre').kind,'success');
      assert.throws(()=>run('repeat-cmd','set lamp = jade'),/different payload/u);
      assert.equal(run('repeat-erase','forget lamp').kind,'success');
      assert.equal(run('repeat-cmd','set lamp = ochre').text,'Write command already processed.');
      assert.match(run('not-recreated','get lamp').text,/No memory/u);
      assert.equal(run('fresh','set lamp = jade').kind,'success');
      assert.equal(run('repeat-erase','forget lamp').kind,'success');
      assert.equal(run('get','get lamp').text,'jade');
    } finally {Date.now=originalNow;}
    const query={...message,id:'ordinary-question',content:[{type:'text',text:'What is my lamp?'}]};
    const select=()=>events.get('agent/pre-step')({agent,signal},async()=>({kind:'enter',messages:[query]}));
    await select();
    sql.exec('ALTER TABLE mem_states RENAME TO test_offline_states');
    await assert.rejects(select,/mem_states/u);
    sql.exec('ALTER TABLE test_offline_states RENAME TO mem_states');
    assert.ok(metrics.some(m=>m.operation==='select' && m.outcome==='error'));
    assert.ok(metrics.some(m=>m.operation==='write' && m.outcome==='error'));
    for (const op of ['select','write','forget']) assert.ok(metrics.some(m=>m.operation===op && m.outcome==='ok'));
    assert.ok(metrics.every(m=>Object.keys(m).sort().join(',')==='durationMs,operation,outcome' &&
      Number.isFinite(m.durationMs) && m.durationMs>=0));
  } finally {
    diagnostics.unsubscribe(listener);
    sql.close();
    effects.reverse().forEach(dispose=>dispose());
  }
});
