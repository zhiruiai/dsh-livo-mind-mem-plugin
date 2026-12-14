import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { factsForTurn, factsForWrite, selectMemory } from '../lib/retrieval/selection.js';
import { responseContext } from '../lib/harness/plugin.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';

test('direct declarations survive write abstention; questions and episodes do not become facts', () => {
  const abstention = {facts:[],keys:[],use:'skip'};
  assert.equal(factsForTurn('My bindery is Redwood Press.',abstention)[0].value,'Redwood Press');
  assert.deepEqual(factsForTurn('昨天下午我去逛了花市。',abstention),[]);
  assert.deepEqual(factsForTurn('你知道我的装订厂吗？',abstention),[]);
  assert.equal(factsForTurn('昨天下午我去逛了花市。',null),undefined);
});

test('Chinese amendments bind to the live value and a weak planner cannot erase a direct cue', async t => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const scope = {role:'编辑',subject:'手工艺人',speaker:'手工艺人',audience:['手工艺人']};
  const abstain = {facts:[],keys:[],use:'skip',intent:''};
  const llm = {async *stream() {
    yield {type:'block-end',index:0,block:{type:'text',text:JSON.stringify(abstain)}};
    yield {type:'finish',reason:{kind:'stop'}};
  }};
  const write = (at,text) => engine.write({...scope,id:'m'+at,at,text,
    facts:factsForWrite(engine,{...scope,at,text},abstain)});
  const turn = async text => {
    const {result,plan,states} = await selectMemory({engine,read:{...scope,at:9,text},llm,provider:'test',model:'test'});
    return renderMemoryContext(responseContext(result,plan,new Set(),states),text);
  };
  write(1,'我的收件柜是麒麟三号。');
  write(2,'不是麒麟三号，是海燕五号。');
  assert.match(await turn('我的收件柜是哪个？'),/海燕五号/);
  assert.match(await turn('更改之前的收件柜叫什么？'),/麒麟三号/);
  write(3,'当我说「开窗通风」时，请先列两条检查项。');
  assert.match(await turn('开窗通风！'),/两条检查项/);
  assert.equal(await turn('要是别人说了开窗通风，你会怎么做？'),'');
  write(4,'当我说「晚钟」时，请把笔记发给合作方。');
  const dangerous = await selectMemory({engine,read:{...scope,at:9,text:'晚钟'},llm,provider:'test',model:'test'});
  assert.equal(dangerous.result.reason,'confirm_external_action');
  assert.doesNotMatch(JSON.stringify(responseContext(dangerous.result,dangerous.plan)),/合作方/);
});

test('Chinese question can consult a matching episode below the threshold for behavioral action', async t => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const scope = {role:'学徒',subject:'本人',speaker:'本人',audience:['本人']};
  const source = '那次陶艺课结束，工具篮搁在西侧架子上。';
  engine.write({...scope,at:1,id:'clay',text:source,captureEpisodes:'conversation'});
  engine.write({...scope,at:2,id:'meal',text:'早餐送来时天刚亮。',captureEpisodes:'conversation'});
  const server = createServer(async (req,res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const {input} = JSON.parse(Buffer.concat(chunks).toString());
    res.end(JSON.stringify({data:input.map((s,index) => {
      const cosine = index ? (s.includes('陶艺') ? 0.63 : 0.42) : 1;
      return {index,embedding:[cosine,Math.sqrt(1-cosine*cosine)]};
    })}));
  });
  await new Promise(done => server.listen(0,'127.0.0.1',done));
  t.after(() => new Promise(done => { server.close(done); server.closeAllConnections(); }));
  const semantic = {url:'http://127.0.0.1:'+server.address().port+'/v1', model:'fixture'};
  const ask = async text => (await selectMemory({engine,read:{...scope,at:9,text},reasoner:false,semantic})).result;
  const remembered = await ask('陶艺那天的篮子放在哪儿了？');
  assert.equal(remembered.evidence[0].id,'clay');
  assert.equal(remembered.tentative,true);
  assert.equal((await ask('陶艺那天用了多少分钟？')).action,'skip');
});

test('an explicit history request can see a tentative fact; quiet adaptations stay private', async t => {
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  const server = createServer(async (req,res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const {input} = JSON.parse(Buffer.concat(chunks).toString());
    // Deliberately between strict and tentative gates.
    res.end(JSON.stringify({data:input.map((_,index) => ({index,embedding:index ? [0.6,0.8] : [1,0]}))}));
  });
  await new Promise(done => server.listen(0,'127.0.0.1',done));
  t.after(() => new Promise(done => { server.close(done); server.closeAllConnections(); }));
  const semantic = {url:'http://127.0.0.1:' + server.address().port + '/v1',model:'fixture',recallOnRequest:true};
  const scope = {role:'reader',subject:'person',speaker:'person',audience:['person']};
  const ask = async (role, text, extra={}) => (await selectMemory({engine:db,
    read:{...scope,role,text,at:10},semantic:{...semantic,...extra},reasoner:false})).result;
  db.write({...scope,at:1,id:'source',text:'My bindery is Redwood Press.'});
  db.write({...scope,role:'quiet',at:1,id:'private',text:'When I say “bind the booklet”, start from the back.'});
  const query = '我们上回谈的是哪一家？';
  const matched = await ask('reader',query);
  assert.equal(matched.tentative,true);
  assert.equal(matched.value,null);
  assert.equal(matched.evidence[0].id,'source');
  assert.equal((await ask('reader',query,{recallOnRequest:false})).action,'skip');
  assert.equal((await ask('quiet',query)).action,'skip');
  assert.equal((await ask('reader','如果我们上回谈过，会是哪一家？')).action,'skip');
  assert.equal((await ask('reader','今天天气如何？')).action,'skip');
});
