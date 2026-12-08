import test from 'node:test';
import assert from 'node:assert/strict';
import {groundedAnswerCandidate as candidate, recoverGroundedAnswer as recover} from '../lib/answer/grounded-answer.js';
const raw=s=>({memory:s});
function fact(key,value,quote,extra={}) {
  return {items:[{key,value,evidence:[{id:'source-1',quote}],action:'explicit',...extra}]};
}
test('location selects its entity and clause equally from a raw source or an authorized state',()=>{
  const quote='我把蓝线夹放在窗边的小匣子，我把裁纸刀收进右边抽屉。';
  const q='我的蓝线夹放在哪里？';
  for(const data of [raw(quote),fact('蓝线夹的位置','窗边的小匣子',quote)]) {
    assert.equal(candidate(q,data).certainty,'direct');
    assert.equal(recover('我暂时不清楚。',q,data),'在窗边的小匣子。');
    assert.equal(recover('你把它放在窗边的小匣子。',q,data),'你把它放在窗边的小匣子。');
  }
  assert.equal(recover('不知道','裁纸刀放哪了？',raw(quote)),'在右边抽屉。');
  for(const q of ['裁纸刀的品牌是什么？','我同事的裁纸刀在哪？','如果要出门，蓝线夹放哪里好？','为什么蓝线夹放在这儿？']) assert.equal(candidate(q,raw(quote)),null,q);
});

test('earlier versus current, denied values and a correction with an omitted noun',()=>{
  const q='我的看台编号是多少？';
  const src=raw('我的看台编号以前是 J-31，现在改成了 M-42。');
  assert.equal(recover('不知道',q,src),'M-42。');
  assert.equal(recover('J-31。',q,src),'M-42。');
  assert.equal(recover('J-88。',q,src),'M-42。');
  assert.equal(recover('我的看台编号是 M-42。',q,src),'我的看台编号是 M-42。');
  assert.equal(recover('不知道','我的看台编号改之前是多少？',src),'J-31。');
  const rejected=raw('我的看台编号不是 J-31，而是 M-42。');
  assert.equal(recover('是 J-31。',q,rejected),'M-42。');
  assert.equal(candidate('我的看台编号以前是多少？',rejected),null);
  assert.equal(recover('不知道','打孔板在哪儿？',raw('我把打孔板放在东柜，后来挪到了北柜。')),'在北柜。');
});

test('multiple possible answers, source restrictions and attribute mismatch abstain',()=>{
  const q='我的排练室是哪间？';
  for(const data of [raw('我的排练室是北门，我的排练室是西厢。'),raw('同事说，我的排练室是西厢。'),
    raw('只在试演时，我的排练室是西厢。'), raw('如果临时换场地，我的排练室是西厢。'),
    {memory:'我的排练室是西厢。',tentative:true},fact('排练室','西厢','我的排练室是东门。'),
    {items:[{key:'排练室',value:'西厢',action:'explicit',evidence:[]}]},
    {items:[{key:'排练室',value:'西厢',action:'adapt',evidence:[{id:'s'}]}]}]) {
    assert.equal(candidate(q,data),null,JSON.stringify(data));
  }
  const d=raw('我的排练室是二号楼。');
  for (const text of ['我的排练室几点开门？','我的排练室是什么颜色？','我的排练室装修材料是什么？','我朋友的排练室是哪间？','不要提以前的事，我的排练室是哪间？']) assert.equal(candidate(text,d),null,text);
  assert.equal(candidate('我最初的排练室是哪间？',d),null);
});

test('verified scene and literal cue permit a conversational proposal without reporting completion',()=>{
  const q='我准备开讲了。';
  const picked={verifiedBehavior:{action:'adapt',grounding:'matched_scene',value:'先试一下话筒'}};
  const d=raw('当我说「我准备开讲了」时，请先试一下话筒。');
  for(const source of [picked,d]) {
    assert.equal(candidate(q,source).kind,'behavior');
    assert.equal(recover('好的。',q,source),'先试一下话筒。');
    assert.equal(recover('不知道',q,source),'先试一下话筒。');
    assert.equal(recover('先试一下话筒，再按流程开始。',q,source),'先试一下话筒，再按流程开始。');
  }
  assert.equal(candidate('我还没准备开讲。',picked),null);
  assert.equal(candidate('我的朋友准备开讲了。',picked),null);
  assert.equal(candidate(q,{verifiedBehavior:{...picked.verifiedBehavior,grounding:'semantic'}}),null);
  assert.equal(candidate(q,{verifiedBehavior:{...picked.verifiedBehavior,value:'先给记者发送设备清单'}}),null);
  assert.equal(candidate('开讲',d),null);
});
test('an attributable tentative quote must independently answer the target fact and never authorizes an action',()=>{
  const input={tentative:true,evidence:[{id:'turn-1',quote:'我把橡皮章收在棉布袋。'}]};
  assert.equal(recover('我不知道。','橡皮章放在哪儿？',input),'在棉布袋。');
  assert.equal(candidate('橡皮章刻的是什么名字？',input),null);
  assert.equal(candidate('橡皮章放在哪儿？',{...input,evidence:[{quote:input.evidence[0].quote}]}),null);
  const scene={tentative:true,evidence:[{id:'x',quote:'当我说「点名」时，请先问我有几人。'}],
    verifiedBehavior:{action:'adapt',grounding:'direct',value:'先问我有几人'}};
  assert.equal(candidate('点名',scene),null);
});

test('an object assigned to me survives a neighboring actor using the same verb',()=>{
  const quote='排练那天是我负责敲铜锣，同伴敲的是木鱼。';
  const q='排练分工时我敲的是哪一件？';
  for(const data of [raw(quote),fact('排练器物','铜锣',quote),{tentative:true,evidence:[{id:'rehearsal',quote}]}]) {
    assert.equal(candidate(q,data)?.value,'铜锣');
    assert.equal(recover('你敲的是木鱼。',q,data),'铜锣。');
    assert.equal(recover('木鱼。',q,data),'铜锣。');
    assert.equal(recover('同伴敲的是木鱼。',q,data),'同伴敲的是木鱼。');
    assert.equal(recover('你敲铜锣，同伴敲木鱼。',q,data),'你敲铜锣，同伴敲木鱼。');
  }
  for(const question of ['我和同伴分别敲的是什么？','同伴敲的是哪一件？','我同伴敲的是什么？','赛艇时我敲的是哪一件？','我敲的东西是什么颜色？']) {
    assert.equal(candidate(question,raw(quote)),null,question);
  }
  for(const source of ['排练时我敲铜锣，我敲木鱼。','排练时她让我敲铜锣，同伴敲木鱼。','如果排练，我会敲铜锣，同伴敲木鱼。','排练时我敲铜锣或木鱼。']) {
    assert.equal(candidate(q,raw(source)),null,source);
  }
  assert.equal(candidate(q,fact('past/器物','铜锣',quote,{version:'previous'})),null);
  assert.equal(candidate('展出时我敲的是哪一件？',raw('排练时我敲铜锣，展出时同伴敲木鱼。')),null);
});

test('an explicitly named category yields its value only in the corresponding scene and property',()=>{
  const tools=raw('我常带去测绘的工具是激光尺，外箱侧面贴了蓝星标签。');
  for(const q of ['测绘时我通常用什么工具？','我在测绘时通常用什么工具？']) {
    assert.equal(candidate(q,tools)?.value,'激光尺');
    assert.equal(recover('工具。',q,tools),'激光尺。');
    assert.equal(recover('你用的是激光尺。',q,tools),'你用的是激光尺。');
    assert.equal(recover('工具很重要。',q,tools),'工具很重要。');
  }
  for(const question of ['露营时我通常用什么工具？','我在露营时通常用什么工具？','测绘时我的工具是什么颜色？','测绘时我用什么品牌的工具？','我同事测绘时用什么工具？']) assert.equal(candidate(question,tools),null,question);
  assert.equal(candidate('写生时我常喝什么饮品？',raw('写生时我的饮品是荞麦茶，搭档喝的是豆浆。'))?.value,'荞麦茶');
  assert.equal(candidate('午休时我的活动是什么？',raw('午休时我的活动是慢走。'))?.value,'慢走');
  assert.equal(candidate('测绘时我通常用什么工具？',raw('我常带去测绘的工具是卷尺，我带去测绘的工具是直尺。')),null);
  assert.equal(candidate('写生时我常拿什么饮品？',raw('写生时我拿调色盘。')),null);
});
