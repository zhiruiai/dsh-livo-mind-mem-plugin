import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {mkdtempSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import test from 'node:test';
import {MemoryEngine} from '../lib/memory/engine.js';
import {rankStates, mergeCandidates, pickSemantic} from '../lib/retrieval/semantic.js';

const read = {role:'helper', subject:'Ada', audience:['Ada'], at:20, text:'focus'};
function engine(t, path = ':memory:') {
  const e = new MemoryEngine(path);
  t.after(() => e.close());
  return e;
}
function add(e, id, key, value, extra={}) {
  e.write({...read, id, at:5, text:value, speaker:'Ada', facts:[{key,value,cue:'',kind:'fact'}], ...extra});
}
async function service(t, reply) {
  const requests = [];
  const server = createServer(async (req,res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const parsed = JSON.parse(body);
    requests.push({inputs:parsed.input, model:parsed.model, auth:req.headers.authorization, url:req.url});
    const data = await reply(parsed.input);
    res.setHeader('content-type','application/json');
    res.end(JSON.stringify({data}));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => {server.closeAllConnections(); return new Promise(resolve => server.close(resolve));});
  return {config:{url:`http://127.0.0.1:${server.address().port}/v1`,model:'fixture'},requests};
}
const embeddings = inputs => inputs.map((text,index) => ({
  index, embedding: text.includes('quartz') || text === read.text ? [3,4] : [4,-3],
})).reverse();

test('uses provider indices, ranks by cosine and caches only authorized state embeddings', async t => {
  const e = engine(t);
  add(e,'a','length','quartz');
  add(e,'b','height','mica');
  const {config,requests} = await service(t,embeddings);
  const states = e.listStates(read);
  const rank = () => rankStates({states,text:read.text,config});
  const results = await rank();
  assert.deepEqual(results.map(x => x.key),['length','height']);
  assert.ok(results[0].score > 0.99 && Math.abs(results[1].score) < 0.00001);
  assert.deepEqual(pickSemantic(results,config),{keys:['length'],source:'semantic'});
  assert.deepEqual(mergeCandidates(states,results,2).map(s => s.key),['height','length']);
  await rank();
  assert.deepEqual(requests.map(r => r.inputs.length),[3,1]);
  assert.equal(requests[0].url,'/v1/embeddings');
  assert.equal(requests[0].model,'fixture');
  assert.equal(requests[0].auth,undefined);
});

test('rejects unmarked, mixed and stale views and isolates identical content across audiences', async t => {
  const e = engine(t), group = ['Ada','Bea'];
  add(e,'pub','open','quartz',{audience:group});
  add(e,'priv','secret','private mica');
  const {config,requests} = await service(t,embeddings);
  const groupView = e.listStates({...read,audience:group});
  const privateView = e.listStates(read);
  await rankStates({states:groupView,config,text:'focus'});
  assert.equal(requests[0].inputs.length,2);
  assert.ok(!requests[0].inputs.join(' ').includes('private'));
  await rankStates({states:privateView,config,text:'focus'});
  assert.equal(requests[1].inputs.length,3);
  assert.equal(await rankStates({states:[{...groupView[0]}],config,text:'focus'}),null);
  assert.equal(await rankStates({states:[groupView[0],privateView[0]],config,text:'focus'}),null);
  e.forget({...read,id:'del',speaker:'Ada',key:'secret'});
  assert.equal(await rankStates({states:privateView,config,text:'focus'}),null);
  assert.equal(requests.length,2);
  await rankStates({states:e.listStates(read),text:'focus',config});
  assert.equal(requests[2].inputs.length,2);
  assert.ok(!requests[2].inputs.join(' ').includes('private'));
});

test('cross-connection erasure during provider inference invalidates the result', async t => {
  const dir = mkdtempSync(join(tmpdir(),'mind-semantic-'));
  const db = join(dir,'state.db');
  const e = new MemoryEngine(db), other = new MemoryEngine(db);
  t.after(() => {e.close(); other.close(); rmSync(dir,{recursive:true,force:true});});
  add(e,'priv','secret','quartz');
  const {config,requests} = await service(t,inputs => {
    other.forget({...read,id:'erase',speaker:'Ada',key:'secret'});
    return embeddings(inputs);
  });
  const states = e.listStates(read);
  assert.equal(await rankStates({states,config,text:'focus'}),null);
  assert.equal(await rankStates({states,config,text:'focus'}),null);
  assert.equal(requests.length,1);
  assert.deepEqual(e.listStates(read),[]);
});

test('interleaved writes only re-encode newly visible content and an explicit forget resets the cache', async t => {
  const e = engine(t), {config,requests} = await service(t,embeddings);
  const rank = () => rankStates({states:e.listStates(read),text:read.text,config});
  add(e,'a','mineral','quartz');
  await rank();
  add(e,'b','metal','copper');
  await rank();
  add(e,'replace','mineral','basalt',{at:8});
  await rank();
  assert.deepEqual(requests.map(r=>r.inputs.length),[2,2,2]);
  assert.ok(requests[2].inputs[1].includes('basalt'));
  e.forget({...read,id:'erase',speaker:'Ada',key:'metal'});
  await rank();
  assert.equal(requests[3].inputs.length,2);
  assert.ok(requests[3].inputs[1].includes('basalt'));
});

test('abstains on malformed server responses, missing credentials, ties and disabled configuration', async t => {
  const e = engine(t);
  add(e,'a','a','x');
  const states = e.listStates(read);
  const {config,requests} = await service(t,inputs => inputs.map(() => ({index:0,embedding:[1,1]})));
  assert.equal(await rankStates({states,config,text:'focus'}),null);
  assert.equal(await rankStates({states,config:{...config,apiKeyEnv:'MIND_TEST_ABSENT_XK88'},text:'focus'}),null);
  assert.equal(await rankStates({states,config:null,text:'focus'}),null);
  assert.equal(requests.length,1);
  assert.equal(pickSemantic([{key:'a',score:0.6}]),null);
  assert.equal(pickSemantic([{key:'a',score:0.80},{key:'b',score:0.79}]),null);
  await assert.rejects(rankStates({states,config,text:'focus',signal:AbortSignal.abort()}));
});
