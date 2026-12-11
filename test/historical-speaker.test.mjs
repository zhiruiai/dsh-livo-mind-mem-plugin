import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';

test('recover an older topical statement only for its own speaker and visible source', async t => {
  const engine = new MemoryEngine(':memory:');
  const scope = {role:'assistant', subject:'owner', speaker:'owner', audience:['owner']};
  const add = (id,at,text) => engine.write({...scope,id,at,text,facts:[],captureEpisodes:'conversation'});
  const server = createServer(async (req,res) => {
    const body=[]; for await (const b of req) body.push(b);
    const {input}=JSON.parse(Buffer.concat(body));
    res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({data:
      input.map((s,index)=>({index,embedding:s.includes('巡展')?[1,0]:[0,1]}))}));
  });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(async()=>{ engine.close();server.closeAllConnections();await new Promise(done=>server.close(done)); });
  const semantic={model:'test',url:'http://127.0.0.1:'+server.address().port};
  add('others',1,'乔竹：巡展那天寄来的礼盒是蓝色。');
  add('evidence',2,'陆遥：巡展夜场人手不够，我就不再参加夜班了。');
  for (let n=0;n<14;n++) add('other'+n,3+n,(n%2?'陆遥':'乔竹')+'：今天练习朗诵第'+n+'段。');
  const ask=async (text,opts={})=>(await selectMemory({engine,read:{...scope,at:50,text,...opts},reasoner:false,mind:true,semantic})).result.evidence.map(x=>x.id);
  assert.deepEqual(await ask('陆遥当年为什么调整巡展安排？'),['evidence']);
  assert.deepEqual(await ask('陆遥提到的航班几点起飞？'),[]);
  assert.deepEqual(await ask('左寻当年为什么调整巡展安排？'),[]);
  assert.deepEqual(await ask('陆遥当年为什么调整巡展安排？',{audience:['owner','guest']}),[]);
  add('withdrawn',40,'陆遥：关于巡展我说错了。');
  assert.deepEqual(await ask('陆遥当年为什么调整巡展安排？'),[]);
});
