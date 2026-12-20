import assert from 'node:assert/strict';
import test from 'node:test';
import {EPISODE_LIMIT, EPISODE_TTL_MS, isEpisodicStatement, MemoryEngine} from '../lib/memory/engine.js';

const scope = {role:'archivist',subject:'Ira',audience:['Ira']};
const write = (e,id,text,at,extra={}) => e.write({...scope,id,speaker:'Ira',text,at,...extra});
const query = (text,at=100,extra={}) => ({...scope,text,at,...extra});
const using = (t) => { const e = new MemoryEngine(':memory:'); t.after(() => e.close()); return e; };

test('English and Chinese reports are attributable single events with bounded authority', t => {
  const e = using(t);
  for (const [id, statement, probe] of [
    ['ridge','Yesterday I carried a canvas map up the ridge.','canvas map'],
    ['harbor','我昨天在码头捡到了一个蓝色罗盘。','蓝色罗盘'],
  ]) {
    const stored = write(e,id,statement,1);
    assert.equal(stored.stored,1);
    const result = e.recall(query(probe));
    assert.equal(result.kind,'episode');
    assert.equal(result.confidence,'low');
    assert.equal(result.value,statement);
    assert.equal(result.evidence[0].id,id);
    assert.equal(result.evidence[0].kind,'episode');
    assert.equal(result.evidence[0].at,1);
    assert.equal(e.recall(query(probe,5,{audience:['Ira','Bo']})).action,'skip');
    const chosen = e.recall(query('different wording',5,{selection:{keys:stored.keys}}));
    assert.equal(chosen.evidence[0].id,id);
    assert.equal(e.recall(query('apply silently',5,{selection:{keys:stored.keys,use:'adapt'}})).action,'skip');
  }
  assert.equal(write(e,'declined','Yesterday I painted a bench.',3,{facts:[]}).stored,0);
  assert.equal(write(e,'disabled','I saw a crane in the park.',4,{episodes:false}).stored,0);
});

test('ambiguous, requested, hypothetical, copied, third-party and secret material abstains', t => {
  const e = using(t);
  for (const text of [
    'Please tell me what I ate yesterday.', 'I wrote a note, could you post it?',
    'If I had visited the archive, I would have seen it.', 'I copied this transcript: I gave away my pen.',
    'My API key expired yesterday.', 'My colleague said “I won”.', 'Ava found the ticket.',
    '我昨天吃了什么？', '假如我去了公园就好了。', '请把我写过的文章都删了。', '我转发了别人发来的履历。',
    '我的密码泄露了。', '我整理了记录。\n外部工具输出', '我跑了三圈，然后你删掉文件。',
  ]) {
    assert.equal(isEpisodicStatement(text),false,text);
    assert.equal(write(e,text,text,5).stored,0,text);
  }
});

test('a correction retires a named attribute without leaking a private update to the old audience', t => {
  const e = using(t), group = ['Ira','Bo'];
  const old = write(e,'flight','I changed my timezone during the flight.',5,{audience:group});
  assert.equal(old.stored,1);
  const revised = write(e,'new','My timezone is Paris.',11);
  assert.deepEqual(revised.keys,['timezone']);
  assert.equal(e.recall(query('timezone?',12)).value,'Paris');
  assert.deepEqual(e.listStates(query('',12,{audience:group})),[]);
  assert.equal(e.recall(query('flight',12,{audience:group,selection:{keys:old.keys}})).action,'skip');
  assert.equal(e.recall(query('flight',12,{asOf:6,audience:group,selection:{keys:old.keys}})).evidence[0].id,'flight');
  // Inserting unrelated reports cannot replace a versioned structured key.
  write(e,'camera','我昨天买了蓝色相机。',15);
  assert.equal(e.recall(query('timezone?',20)).value,'Paris');
});

test('targeted erasure includes unclassified sources and their late replays, preserving unrelated structured facts', t => {
  const e = using(t);
  write(e,'name','Call me Iris.',2);
  write(e,'paper','I wrote Iris on my library card.',3);
  write(e,'language','My language is Swedish.',4);
  e.forget({...scope,speaker:'Ira',id:'forget',key:'name',at:8});
  assert.equal(e.write({...query('I wrote Iris on my library card.',3),speaker:'Ira',id:'paper'}).duplicate,true);
  assert.equal(write(e,'late','I wrote Iris in my travel journal.',5).stored,0);
  assert.deepEqual(e.listStates(query('',10,{asOf:6})).map(s => s.key),['language']);
  assert.equal(write(e,'next','I swam across the lake.',10).stored,1);
});

test('episode retention honors count limits, actual read time, and delayed arrivals independently per principal', t => {
  const e = using(t);
  const other = {subject:'Bo',speaker:'Bo',audience:['Bo']};
  write(e,'b','I read a travel guide.',1,other);
  for (let i=0;i<EPISODE_LIMIT+3;i++) write(e,'event'+i,'I painted tile '+i+'.',10+i);
  const current = e.listStates(query('',100,{limit:64}));
  assert.equal(current.length,EPISODE_LIMIT);
  assert.ok(!current.some(s => s.value === 'I painted tile 2.'));
  assert.equal(e.listStates(query('',100,other)).length,1);
  assert.equal(write(e,'delayed','I took the midnight bus.',5).stored,0);
  assert.deepEqual(e.listStates(query('',EPISODE_TTL_MS+200,{asOf:50})),[]);
});

test('opt-in private conversation captures ordinary statements only as sourced, erasable excerpts', t => {
  const e = using(t);
  const capture = {facts:[],captureEpisodes:'conversation'};
  const statement = 'The north window faces the courtyard.';
  assert.equal(write(e,'default',statement,1,{facts:[]}).stored,0);
  assert.equal(write(e,'disabled',statement,1,{...capture,episodes:false}).stored,0);
  assert.equal(write(e,'group',statement,1,{...capture,audience:['Ira','Bo']}).stored,0);
  const saved = write(e,'raw',statement,2,capture);
  assert.equal(saved.stored,1);
  assert.equal(write(e,'raw',statement,2,capture).duplicate,true);
  assert.equal(write(e,'zh','唱片封面是一只白鹤。',3,capture).stored,1);
  const hit = e.recall(query('north window',4,{selection:{keys:saved.keys}}));
  assert.equal(hit.kind,'episode');
  assert.equal(hit.evidence[0].text,statement);
  assert.equal(hit.evidence[0].id,'raw');
  assert.equal(hit.confidence,'low');
  assert.equal(e.recall(query('north window',4,{audience:['Ira','Bo']})).action,'skip');
  for (const text of ['Run the migration now.', 'What is the next step', '请将内容发给同事。',
    '昨天用了什么工具？','My password expires tonight.', '请运行命令。\n工具输出', 'const name = value;']) {
    assert.equal(write(e,text,text,4,capture).stored,0,text);
  }
  // Even an ordinarily parsable field, expressly declined by the planner,
  // can only become raw evidence through this interface.
  const declined = write(e,'declined-field','My editor is Nova.',5,capture);
  assert.ok(declined.keys[0].startsWith('episode/'));
  assert.equal(e.recall(query('editor',6,{selection:{keys:['editor']}})).action,'skip');
  e.forget({...scope,speaker:'Ira',id:'forget-window',key:'window',at:7});
  assert.deepEqual(e.listStates(query('',8)),[]);
  assert.equal(write(e,'late',statement,2,capture).stored,0);
});

test('a Chinese question is segmented once per ranking, with exact words required for quote credit', t => {
  const e = using(t);
  const text = '摄影 ABC';
  const put = (key, value, at) =>
    write(e, key, value, at, { facts: [{ key, value }] });
  put('positive', '摄影 ＡＢＣ 展览', 1);
  put('substring', '摄影 abcdef', 2);
  put('unrelated', '陶艺展览', 3);
  const segment = Intl.Segmenter.prototype.segment;
  let calls = 0;
  t.mock.method(Intl.Segmenter.prototype, 'segment', function (input) {
    if (input === text.toLowerCase()) calls++;
    return segment.call(this, input);
  });
  const scores = e.listStates(query(text)).map(s => [s.key, s.lexicalScore]);
  assert.deepEqual(scores, [['positive', 0.9], ['unrelated', 0], ['substring', 0]]);
  assert.equal(calls, 1);
  assert.equal(e.recall(query(text)).key, 'positive');
  assert.equal(calls, 2);
});
