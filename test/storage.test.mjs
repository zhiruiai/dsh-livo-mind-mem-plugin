import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {MemoryEngine} from '../lib/memory/engine.js';
import {storageCommand} from '../lib/memory/storage.js';

const user = {role:'assistant',subject:'a',speaker:'a',audience:['a']};
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(),'mind-mem-recovery-'));
  const path = join(dir,'active.sqlite');
  const db = new MemoryEngine(path);
  t.after(async()=>{db.close(); await rm(dir,{recursive:true,force:true,maxRetries:3});});
  function save(key,value,at) {
    const text = '我的'+key+'是'+value+'。';
    db.write({...user,at,id:'event-'+at,text,facts:[{key,value}],captureEpisodes:'conversation'});
  }
  return {path,db,at:name=>join(dir,name),save};
}

test('online WAL backup reopens on its own and retains committed values and erasures',async t=>{
  const f = await fixture(t);
  const wal = new DatabaseSync(f.path);
  try { wal.exec('PRAGMA journal_mode=WAL'); } finally { wal.close(); }
  f.save('颜色','青色',10);
  f.save('站点','西港',11);
  f.db.forget({...user,id:'forget-color',at:12,key:'颜色'});
  const snapshot = f.at('sealed.sqlite'), cp = f.at('deletions.json'), restored = f.at('restored.sqlite');
  const receipt = await storageCommand(['backup',f.path,snapshot]);
  assert.equal((await storageCommand(['checkpoint',f.path,cp])).storeId,receipt.storeId);
  assert.equal((await storageCommand(['restore',snapshot,cp,receipt.sha256,restored])).restored,true);
  const copy = new MemoryEngine(restored);
  try {
    const get = key=>copy.recall({...user,at:15,text:key,selection:{keys:[key]}}).value;
    assert.equal(get('站点'),'西港');
    assert.ok(!get('颜色'));
    copy.write({...user,id:'delayed',at:9,text:'我的颜色是蓝色。',facts:[{key:'颜色',value:'蓝色'}]});
    assert.ok(!get('颜色'));
  } finally { copy.close(); }
  await assert.rejects(storageCommand(['restore',snapshot,cp,receipt.sha256,restored]),/new destination/);
});

test('old snapshots fail closed after a deletion, also for previously empty scopes',async t=>{
  const f = await fixture(t);
  f.save('站点','西港',10);
  const snapshot=f.at('old'), stamp=f.at('latest'), output=f.at('restored');
  const receipt = await storageCommand(['backup',f.path,snapshot]);
  f.db.forget({...user,id:'revoke',key:'以后才到的数据',at:11});
  await storageCommand(['checkpoint',f.path,stamp]);
  await assert.rejects(storageCommand(['restore',snapshot,stamp,receipt.sha256,output]),/checkpoint disagree/);
  await assert.rejects(stat(output),{code:'ENOENT'});
});

test('restore rejects the wrong store, damaged input, and orphaned sidecars',async t=>{
  const f=await fixture(t), g=await fixture(t);
  const snapshot=f.at('snapshot'), cp=f.at('cp'), other=f.at('cp-other'), target=f.at('new');
  const {sha256}=await storageCommand(['backup',f.path,snapshot]);
  await storageCommand(['checkpoint',f.path,cp]);
  await storageCommand(['checkpoint',g.path,other]);
  await assert.rejects(storageCommand(['restore',snapshot,other,sha256,target]),/checkpoint disagree/);
  await writeFile(target+'-wal','existing data');
  await assert.rejects(storageCommand(['restore',snapshot,cp,sha256,target]),/sidecar/);
  assert.equal(await readFile(target+'-wal','utf8'),'existing data');
  await writeFile(snapshot,'damaged snapshot');
  await assert.rejects(storageCommand(['restore',snapshot,cp,sha256,f.at('corrupt-copy')]),/SHA-256 mismatch/);
  await assert.rejects(storageCommand(['check',snapshot]));
});

test('two concurrent publishers cannot overwrite each other',async t=>{
  const f=await fixture(t), target=f.at('one-backup');
  const attempts=await Promise.allSettled([1,2].map(()=>storageCommand(['backup',f.path,target])));
  assert.equal(attempts.filter(a=>a.status==='fulfilled').length,1);
  assert.equal((await storageCommand(['check',target])).integrity,'ok');
});
