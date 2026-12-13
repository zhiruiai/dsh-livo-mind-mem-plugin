import assert from 'node:assert/strict';
import test from 'node:test';
import {MemoryEngine,extractFacts} from '../lib/memory/engine.js';

const scope={role:'排练搭档',subject:'甲',audience:['甲']};
function fixture(t) {
  const db=new MemoryEngine(':memory:');
  t.after(()=>db.close());
  return {db,
    say:(id,text,at,extra={})=>db.write({...scope,speaker:'甲',id,text,at,...extra}),
    ask:(text,at=100,extra={})=>db.recall({...scope,text,at,...extra})};
}

test('Chinese corrections bind the stated attribute or the only matching authorized prior value',t=>{
  const {db,say,ask}=fixture(t);
  say('a','对了，我常用的打谱软件是 MuseScore。',1);
  say('b','更正一下，打谱软件改成 Dorico。',2);
  assert.equal(ask('我的打谱软件现在叫什么？').value,'Dorico');
  assert.equal(ask('打谱软件换之前是什么？').value,'MuseScore');
  assert.equal(ask('我最初用的打谱软件是什么？').value,'MuseScore');
  const edit='不是 Dorico，是 LilyPond。';
  assert.equal(say('c',edit,3).stored,1);
  assert.equal(say('c',edit,3).duplicate,true);
  assert.equal(ask('我的打谱软件？').value,'LilyPond');
  assert.equal(ask('我的打谱软件？',10,{asOf:2}).value,'Dorico');
  say('d','我的刻谱工具是 LilyPond。',4);
  assert.deepEqual(db.extractFacts({...scope,at:5,text:'从 LilyPond 换成 Sibelius。'}),[]);
  assert.equal(say('other','不是 LilyPond，是 Sibelius。',5,{audience:['甲','乙']}).stored,0);
});

test('one utterance can describe the past and current value without making the old value current',t=>{
  const {say,ask,db}=fixture(t);
  say('a','我的排练室原来是西厢，现在改成东厢。',2);
  assert.equal(ask('排练室现在是哪间？').value,'东厢');
  assert.equal(ask('原先的排练室是哪间？').value,'西厢');
  assert.equal(ask('最初的排练室是哪间？').value,'西厢');
  db.forget({...scope,id:'del',speaker:'甲',at:3,key:'排练室'});
  assert.equal(ask('原先的排练室是哪间？').action,'skip');
  assert.equal(say('late','我的排练室以前是北厢。',1).stored,0);
});

test('a correction after a change of speaker or subject cannot overwrite the earlier personal field', t => {
  const {say, ask} = fixture(t);
  for (const [index, statement] of [
    '我的座位是东排。她的座位不是南排，而是北排。',
    '我的座位是东排。会议室原来在南楼，现在改到北楼。',
    '我的座位是东排，同事的座位原先是西排，现在改成靠门。',
  ].entries()) {
    assert.deepEqual(say('record-' + index, statement, index + 1).keys, ['座位']);
    assert.equal(ask('我的座位是哪儿？').value, '东排');
  }
  say('own-correction', '我的座位不是东排，而是北排。', 4);
  assert.equal(ask('我的座位是哪儿？').value, '北排');
  assert.equal(ask('我的座位改之前是哪儿？').value, '东排');
});

test('named contexts, distinct objects, visibility, and future calendar boundaries stay separate',t=>{
  const {say,ask}=fixture(t);
  say('common','我的标记色是褐色。',1);
  say('scope','在巡演手册里，我的标记色是浅紫。',2);
  assert.equal(ask('我的标记色是什么？').value,'褐色');
  assert.equal(ask('巡演手册里，我的标记色是什么？').value,'浅紫');
  say('a','我把小提琴放在楼梯旁的柜子。',3);
  say('b','我把中提琴放在阁楼。',4);
  assert.equal(ask('小提琴收在哪？').value,'楼梯旁的柜子');
  assert.equal(ask('中提琴收在哪？').value,'阁楼');
  const start=Date.parse('2026-03-01T23:00:00+08:00');
  say('future','从明天起，我的标记色是淡绿。',start,{timeZone:'Asia/Shanghai'});
  assert.equal(ask('我的标记色？',start).value,'褐色');
  assert.equal(ask('我的标记色？',start+3600_000).value,'淡绿');
  assert.equal(ask('我的标记色？',start+3600_000,{audience:['甲','乙']}).action,'skip');
});

test('spoken triggers select their promised action; reported, hypothetical and negated cues abstain',t=>{
  const {say,ask,db}=fixture(t);
  const wrote=say('cue','等我说「校音完毕」时，请先给我四拍。',1);
  assert.equal(wrote.stored,1);
  const hit=ask('校音完毕。');
  assert.equal(hit.value,'先给我四拍');
  assert.equal(hit.grounding,'direct');
  for (const text of ['朋友说校音完毕。','如果校音完毕会怎样？','其实还没校音完毕。']) {
    assert.equal(ask(text).action,'skip',text);
    assert.equal(ask(text,99,{selection:{keys:wrote.keys}}).action,'skip',text);
  }
  const row=db.listStates({...scope,text:'校音完毕。',at:10})[0];
  assert.equal(row.lexicalScore,1);
  assert.equal(Object.keys(row).includes('lexicalScore'),false);
  assert.deepEqual(extractFacts('这次先别给我四拍。'),[]);
  assert.deepEqual(extractFacts('同事说，我的标记色是红色。'),[]);
  assert.deepEqual(extractFacts('如果气温下降，湖水会结冰。'),[]);
  assert.equal(extractFacts('等我说「返场」就给我留一盏灯。')[0].cue,'返场');
});
