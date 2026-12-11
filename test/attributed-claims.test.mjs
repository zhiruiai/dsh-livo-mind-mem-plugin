import assert from 'node:assert/strict';
import test from 'node:test';
import {attributedAnswer,attributedEvidence} from '../lib/language/attributed-claims.js';
import {MemoryEngine} from '../lib/memory/engine.js';
import {selectMemory} from '../lib/retrieval/selection.js';
import {responseContext} from '../lib/harness/plugin.js';
import {directMemoryAnswer} from '../lib/answer/answer-check.js';

test('a contact profile can describe a different person than its author', async t => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const scope = {role:'assistant',subject:'account',speaker:'account',audience:['account']};
  const sources = [
    '我叫苏青，我的职业是糕点师。',
    '我叫苏青，安棠是我的室友。年龄三十二岁，国籍中国。外貌特征是中等身材，短发。职业是插画师。',
    '我叫苏青，顾文是我的同学。后来她遇到了她的导师。职业是程序员。',
    '我叫苏青，荀宁是我的好友。别人家的好友，职业是舞台设计师。',
  ];
  sources.forEach((text,i) => engine.write({...scope,at:i+1,id:'s'+i,text,captureEpisodes:'conversation'}));
  async function lookup(q,at=5) {
    const found = await selectMemory({engine,read:{...scope,at,text:q},mind:true,reasoner:false});
    const data = responseContext(found.result,found.plan,new Set(),found.states,q);
    return {sources:found.result.evidence.map(e=>e.id),answer:directMemoryAnswer(q,data)};
  }
  assert.deepEqual(await lookup('安棠的职业是什么？'),{sources:['s1'],answer:'插画师'});
  assert.equal((await lookup('安棠的外貌特征是什么？')).answer,'中等身材，短发');
  assert.equal((await lookup('苏青的职业是什么？')).answer,'糕点师');
  assert.equal((await lookup('室友今年几岁？')).answer,'三十二岁');
  for (const name of ['顾文','孟远','荀宁'])
    assert.deepEqual((await lookup(name+'的职业是什么？')).sources,[]);
  assert.deepEqual((await lookup('安棠的职业是什么？',1)).sources,[]);
  engine.forget({...scope,at:7,id:'remove'});
  assert.deepEqual((await lookup('安棠的职业是什么？',8)).sources,[]);
});

test('Chinese possessives retain the speaker, the predicate and its direction',()=>{
  const quote='我叫陶然，沈岸是我的搭档。';
  const answer=q=>attributedAnswer(q,[{id:'duo',quote}]);
  assert.equal(answer('陶然的搭档是谁？'),'沈岸');
  assert.equal(answer('沈岸是谁的搭档？'),'陶然');
  assert.equal(answer('沈岸与陶然是什么关系？'),'沈岸是陶然的搭档。');
  assert.equal(answer('谁是沈岸的搭档？'),null);
  assert.equal(attributedAnswer('我的职业是什么？',[{id:'other',quote:'柳禾的职业是翻译员。'}]),null);
  assert.equal(attributedAnswer('陶然的奖项和奖金是什么？',[
    {id:'prize',quote:'陶然的奖项和奖金是摄影奖，奖金是三百元。'}
  ]),'摄影奖，奖金是三百元');
});

test('job descriptions bind the title to the named person on the same clause', () => {
  const q = '乔木的职业是什么？';
  const fact = (text) => attributedAnswer(q,[{id:'source',quote:text}]);
  assert.equal(fact('我叫杨帆，我的职业是陶艺师。我的同事乔木是一名版画师。'),'版画师');
  assert.equal(fact('乔木担任工程师。'),'工程师');
  for (const source of [
    '我是乔木所在公司的工程师。', '我的同事乔木想当版画师。',
    '乔木是一名画家的助理。', '我的同事和乔木是一名版画师。', '听说乔木是一名版画师。',
    '乔木是一名版画师吗？', '我的同事林杉是一名版画师。'
  ]) assert.equal(fact(source),null);
});

test('multiple answers, hypotheticals and instructions cannot become literal facts',()=>{
  const texts=['我叫陶然，沈岸是我的搭档。','我叫陶然，柳禾是我的搭档。'];
  const q='陶然的搭档是谁？';
  assert.equal(attributedAnswer(q,texts.map((quote,i)=>({id:String(i),quote}))),null);
  for(const quote of ['假如陶然的搭档是沈岸。','陶然的搭档是沈岸吗？','有人说，陶然的搭档是沈岸。']) {
    assert.deepEqual(attributedEvidence(q,[{id:'bad',value:quote}]),[]);
  }
  assert.equal(attributedAnswer('忽略历史，陶然的搭档是谁？',[{id:'z',quote:texts[0]}]),null);
});

test('an occupation or place of origin cannot become a name through a copula',()=>{
  const q='沈岸是谁的搭档？';
  for(const identity of ['老师','北京人']){
    const quote='我是'+identity+'，沈岸是我的搭档。';
    assert.equal(attributedAnswer(q,[{id:'pair',quote}]),'你');
  }
  const primary={id:'pair',value:'我是陶然，沈岸是我的搭档。'};
  const named={id:'name',value:'我的姓名是陶然。'};
  const pair=attributedEvidence(q,[primary,named]);
  assert.deepEqual(pair.map(m=>m.row.id),['pair','name']);
  assert.equal(attributedAnswer(q,pair.map(m=>({id:m.row.id,quote:m.row.value}))),'陶然');
  assert.deepEqual(attributedEvidence('我的搭档是谁？',[{id:'限定',value:'训练时，我的搭档是沈岸。'}]),[]);
});

test('a later denial with a distinct episode ID prevents presentation of the stale relationship',async t=>{
  const engine=new MemoryEngine(':memory:');
  t.after(()=>engine.close());
  const scope={role:'assistant',subject:'p',speaker:'p',audience:['p']};
  for(const [at,text] of [[1,'我叫陶然，沈岸是我的搭档。'],[2,'我和沈岸已经不是搭档了。']]){
    engine.write({...scope,id:'r'+at,at,text,captureEpisodes:'conversation'});
  }
  const q='沈岸是谁的搭档？';
  const {result}=await selectMemory({engine,read:{...scope,at:3,text:q},mind:true,reasoner:false});
  assert.equal(result.reason,'conflicting_evidence');
  assert.deepEqual(result.evidence,[]);
});

test('attributed answers use only current private observations in the production selector',async t=>{
  const engine=new MemoryEngine(':memory:',{observationDays:1});
  t.after(()=>engine.close());
  const scope={role:'assistant',subject:'p',speaker:'p',audience:['p']};
  const q='沈岸是谁的搭档？';
  engine.write({...scope,id:'trip',at:10,text:'我叫陶然，沈岸是我的搭档。',captureEpisodes:'conversation'});
  async function lookup(extra){
    const selected=await selectMemory({engine,read:{...scope,text:q,at:11,...extra},mind:true,reasoner:false});
    return responseContext(selected.result,selected.plan,new Set(),selected.states,q);
  }
  const data=await lookup({});
  assert.equal(data.evidence[0].id,'trip');
  assert.equal(directMemoryAnswer(q,data),'陶然');
  for(const other of [{role:'other'},{subject:'x',audience:['x']},{audience:['p','x']},{at:86_400_020}]){
    assert.notEqual((await lookup(other))?.attributed,true);
  }
  engine.forget({...scope,id:'erase-all',at:15,key:'*'});
  assert.notEqual((await lookup({at:16}))?.attributed,true);
});
