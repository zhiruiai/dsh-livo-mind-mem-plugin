import assert from 'node:assert/strict';
import test from 'node:test';
import {personalRecord,recordIndex,calendarAnchor} from '../lib/language/personal-record.js';
import {MemoryEngine} from '../lib/memory/engine.js';
import {factsForWrite,selectMemory} from '../lib/retrieval/selection.js';
import {renderMemoryContext} from '../lib/answer/presentation.js';

const scope={role:'r',subject:'甲',speaker:'甲',audience:['甲']};
function entry(title,body,start='2025-06-04 15:26:11',end='2025-06-04 15:26:52'){
  return '我的日历《'+title+'》：'+body+'开始：'+start+'；结束：'+end+'。';
}
function context(...quotes) {
  return {tentative:true,selectedSources:true,sourceOrder:'relevance',
    evidence:quotes.map((quote,i)=>({id:String(i),at:i,quote}))};
}

test('only a complete personal record with a valid ordered second-level interval has field semantics',()=>{
  const source=entry('试灯','核对了蓝色光源。');
  const rec=personalRecord(source);
  assert.equal(rec.body,'核对了蓝色光源。');
  assert.equal(recordIndex(rec),'试灯\n核对了蓝色光源。\n2025年6月4日 15:26:11–15:26:52');
  assert.equal(calendarAnchor('6月4日的试灯由谁负责？').matches(rec),true);
  assert.equal(calendarAnchor('六月四号那次试灯呢？').matches(rec),true);
  assert.equal(calendarAnchor('6月4日前一天的试灯由谁负责？'),null);
  for(const other of [source.replace('我的','同事的'),source+'这之后又改了时间。',
    source.replace('15:26:52','15:26:06'),source.replaceAll('06-04','02-30')])
    assert.equal(personalRecord(other),null);
});

test('the limited reader context distinguishes date, exact time and substantive details',()=>{
  const a=entry('校准灯箱','清点了器材。备用灯是蓝色。');
  const b=entry('检查线路','逐个打开开关。备用线在绿盒里。');
  const body=renderMemoryContext(context(a,b),'当时备用灯和备用线分别是什么情况？',90);
  assert.ok([...body].length<=90);
  assert.match(body,/备用灯是蓝色/u);
  assert.match(body,/备用线在绿盒里/u);
  assert.doesNotMatch(body,/15:26|2025|开始：/u);
  const date=renderMemoryContext(context(a),'我校准灯箱到底是哪一天？');
  assert.match(date,/日期2025年6月4日/u);
  assert.doesNotMatch(date,/15:26/u);
  assert.match(renderMemoryContext(context(a),'校准灯箱是上午几点，到几分几秒？'),/15:26:11–15:26:52/u);
  assert.match(renderMemoryContext(context(a),'校准灯箱这项活动持续多久？'),/15:26/u);
  const conditional=entry('灯箱启用','各部门都需要登记。'.repeat(9)+'但是蓝色灯不再启用。');
  assert.doesNotMatch(renderMemoryContext(context(conditional),'校准灯箱是在哪一天？',46),/灯箱启用|各部门都需要登记/u);
});

test('calendar titles and reported speech do not create mutable facts that hide older notes',t=>{
  const eng=new MemoryEngine(':memory:');t.after(()=>eng.close());
  for (const [i,text] of [entry('试灯','核对了蓝色光源。'),entry('叫车去剧场','司机叫我在东门等候。')].entries()) {
    const read={...scope,id:String(i),at:100+i,text};
    const facts=factsForWrite(eng,read,{facts:[{key:'日历《',value:'别的标题'}]});
    assert.deepEqual(facts,[]);
    eng.write({...read,facts,captureEpisodes:'conversation'});
  }
  const read={...scope,at:200,text:'我的试灯情况怎么样？'};
  assert.deepEqual(eng.listObservations(read).map(row=>row.id).sort(),['0','1']);
  assert.ok(!eng.listStates(read).some(s=>s.key.includes('《')));
  assert.deepEqual(eng.listObservations({...read,audience:['甲','乙']}),[]);
});

test('a current compound attribute correction must answer the precise question',async t=>{
  const eng=new MemoryEngine(':memory:');t.after(()=>eng.close());
  const old='昨天我把布展要用的版画名定为海窗。';
  const update='布展版画名改成石苔，原来那条海窗就别用了。';
  eng.write({...scope,id:'old',at:1,text:old,facts:[],captureEpisodes:'conversation'});
  eng.write({...scope,id:'new',at:2,text:update,facts:[{key:'布展版画名',value:'石苔'}],captureEpisodes:'conversation'});
  const read={...scope,at:3,text:'这次布展要找的版画叫什么？直接报名字。'};
  let calls=0;
  const probe=async r=>selectMemory({engine:eng,read:r,llm:{stream:()=>{calls++;throw Error('no model');}},
    provider:'test',model:'test',reasoner:false,mind:true});
  const {result}=await probe(read);
  assert.equal(result.value,'石苔');
  assert.deepEqual(result.evidence.map(e=>e.id),['new']);
  assert.equal(calls,0);
  for (const other of [{...read,asOf:1},{...read,role:'other'},{...read,audience:['甲','乙']},
    {...read,text:'这次布展要找的版画名的作者是谁？'},{...read,text:'这次布展要找的版画的导演叫什么？'}]) {
    const x=await probe(other);
    assert.notEqual(x.result.value,'石苔',JSON.stringify([other,x.result]));
  }
});
