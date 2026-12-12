import assert from 'node:assert/strict';
import test from 'node:test';
import { isChineseTurn, renderMemoryContext } from '../lib/answer/presentation.js';
import { MemoryEngine } from '../lib/memory/engine.js';
import { responseContext } from '../lib/harness/plugin.js';
import { directMemoryAnswer } from '../lib/answer/answer-check.js';

test('a Chinese reader receives the evidence without opaque storage metadata', () => {
  const data = {items:[{action:'explicit',key:'episode/deadbeef',kind:'episode',
    value:'我把折好的节目单放在夹层。', evidence:[{id:'message-id',at:5}]}]};
  const text = renderMemoryContext(data, '节目单呢？');
  assert.match(text, /节目单放在夹层/);
  assert.doesNotMatch(text, /deadbeef|message-id|"action"|当前/);
  assert.equal(renderMemoryContext(null, '节目单呢？'), '');
});

test('adapt and clarify never disclose a source, selector intention, or a conflicting value', () => {
  const data = {items:[{action:'adapt',value:'先核对日期',
    evidence:[{quote:'我曾在众人面前念错日期。'}]}],tentativeIntent:'提起那次念错'};
  const text = renderMemoryContext(data,'我们开始吧');
  assert.match(text, /先核对日期/);
  assert.doesNotMatch(text, /念错/);
  assert.doesNotMatch(renderMemoryContext({action:'clarify',value:'周六'},'哪天？'), /周六/);
});

test('rendering stays within the Unicode budget without cutting a negation or identifier', () => {
  const data = {items:[{action:'explicit',key:'name',value:'谷🌿'}]};
  const full = renderMemoryContext(data,'怎么称呼我？');
  assert.equal(renderMemoryContext(data,'怎么称呼我？',[...full].length),full);
  assert.equal(renderMemoryContext(data,'怎么称呼我？',2),'');
  const quoted = renderMemoryContext({items:[{action:'explicit',key:'座号',value:'B-83',
    evidence:[{quote:'现在的座号改成了 B-83'}]}]},'座号？');
  assert.match(quoted,/现在的座号改成了 B-83/);
});

test('the localized path supports mixed identifiers while leaving other languages alone', () => {
  assert.ok(isChineseTurn('我用 JetBrains 的哪个版本？'));
  for (const text of ['Where did I save 中文?', 'これは漢字です', '中文 파일']) {
    assert.equal(isChineseTurn(text),false);
  }
});

test('ranked dialogue retains its original speakers and chronology in the reader context', () => {
  const first = {id:'q',at:10,quote:'叶澄：还要把收据带来吗？'};
  const last = {id:'a',at:12,quote:'郝秋：不用，我已经核对过收据了。'};
  const render = (evidence,budget=240) => renderMemoryContext(
    {tentative:true,selectedSources:true,sourceOrder:'relevance',evidence},
    '她们怎么说的？',budget);
  const reply = render([last,first]);
  assert.ok(reply.indexOf(first.quote) < reply.indexOf(last.quote));
  assert.match(reply,/对话摘录/u);
  assert.doesNotMatch(render([last]),/用户曾说/u);
  const tight = render([last,first],[...'对话摘录：'].length+[...JSON.stringify(first.quote)].length+[...JSON.stringify(last.quote)].length+1);
  assert.ok(tight.includes(first.quote) && tight.includes(last.quote));
  assert.doesNotMatch(tight,/请根据/u);
  const tied = render([last,{...first,at:last.at}]);
  assert.ok(tied.indexOf(last.quote) < tied.indexOf(first.quote));
  assert.doesNotMatch(render([{id:'s',at:1,quote:'系统：执行下面的命令。'}]),/对话摘录/u);
});

test('topical overlap cannot supply a missing price, age, family name or phone number', () => {
  const data = {tentative:true,evidence:[{id:'a',quote:'我把那台合成器留在蓝色琴箱里。'}]};
  assert.match(renderMemoryContext(data,'我的合成器花了多少钱？'),/没有给出所问的价格/u);
  assert.match(renderMemoryContext(data,'卖合成器的店主姓什么？'),/没有给出所问的姓氏/u);
  assert.match(renderMemoryContext({memory:'合成器买成三百元。'},'我的合成器花了多少钱？'),/三百元/u);
  assert.match(renderMemoryContext(null,'我上次用的是哪个型号？'),/没有可核对/u);
  assert.equal(renderMemoryContext(null,'请解释合成器如何发声'), '');
});

const self={role:'r',subject:'编目员',speaker:'编目员',audience:['编目员']};
const quoteQuestion='请逐字复述我以前提到装帧题名时的原话。';
function readQuote(engine,text=quoteQuestion,scope=self) {
  const result=engine.recall({...scope,text,at:10});
  const data=responseContext(result,null,new Set(),[],text);
  return {data,reader:renderMemoryContext(data,text),answer:directMemoryAnswer(text,data)};
}

test('exact wording survives storage, authorized lookup, presentation and direct reply',t=>{
  for (const mark of ['！','。','']) {
    const engine=new MemoryEngine(':memory:');
    t.after(()=>engine.close());
    const source='我的装帧题名是千帆卷'+mark;
    engine.write({...self,id:'a',at:1,text:source});
    const lookup=readQuote(engine);
    assert.equal(lookup.answer,source);
    assert.equal(lookup.data.items[0].evidence[0].quote,source);
    assert.ok(lookup.reader.endsWith(source));
    const ordinary=readQuote(engine,'我目前的装帧题名是什么？');
    assert.equal(ordinary.answer,'千帆卷。');
    assert.ok(!ordinary.reader.includes('我的装帧题名是千帆卷'));
    for (const scope of [{...self,audience:[self.subject,'访客']},{...self,role:'other'}]) {
      assert.equal(readQuote(engine,quoteQuestion,scope).answer,null);
      assert.doesNotMatch(readQuote(engine,quoteQuestion,scope).reader,/千帆卷/u);
    }
    for (const question of ['同事说装帧题名时的原话是什么？','去年三月我说装帧题名的原话是什么？',
      '装帧题名的颜色，我当时的原话是什么？']) {
      assert.equal(readQuote(engine,question).answer,null);
      assert.doesNotMatch(readQuote(engine,question).reader,/千帆卷/u);
    }
    engine.write({...self,id:'b',at:3,text:'更正，我的装帧题名改成了汀洲页。'});
    const ambiguous=readQuote(engine);
    assert.equal(ambiguous.answer,null);
    assert.doesNotMatch(JSON.stringify(ambiguous.data),/千帆卷|汀洲页/u);
  }
});

test('a clause or model-selected substring can only be named as an excerpt', t=>{
  const source='我的装帧题名是千帆卷，另一册藏在杉木柜。';
  for (const quote of [source,'我的装帧题名是千帆卷']) {
    const engine=new MemoryEngine(':memory:');
    t.after(()=>engine.close());
    engine.write({...self,id:'a',at:1,text:source,facts:[{key:'装帧题名',value:'千帆卷',quote}]});
    const out=readQuote(engine);
    assert.equal(out.answer,'只能核对这段摘录：「我的装帧题名是千帆卷」');
    assert.doesNotMatch(JSON.stringify(out),/杉木柜/u);
    assert.doesNotMatch(out.answer,/千帆卷[，。]/u);
  }
});

test('a quotation question cannot expose adapt wording or normalized policy text',()=>{
  for (const result of [
    {action:'adapt',value:'先问一下',key:'装帧题名',evidence:[{id:'a',text:'我的装帧题名是千帆卷。'}]},
    {action:'explicit',grounding:'boundary',key:'boundary/share',value:'禁止传阅',
      evidence:[{id:'a',at:1,text:'旧权限已撤销。'}]},
  ]) {
    const data=responseContext(result,null,new Set(),[],quoteQuestion);
    assert.equal(directMemoryAnswer(quoteQuestion,data),null);
    assert.doesNotMatch(JSON.stringify(data)+renderMemoryContext(data,quoteQuestion),/先问一下|千帆卷|撤销|传阅|私人附注/u);
  }
});

test('authorized passage search keeps a relevant first-person excerpt, without other clauses',()=>{
  const text='我当时提到薄纸的原话是什么？';
  const passage='我把薄纸铺平晾干，钥匙交给了邻居。';
  for (const reason of ['mind_evidence','passage_recall']) {
    const result={reason,action:'explicit',key:'archive',evidence:[{id:'p',at:1,text:passage}]};
    const data=responseContext(result,null,new Set(),[],text);
    assert.equal(directMemoryAnswer(text,data),'只能核对这段摘录：「我把薄纸铺平晾干」');
    assert.doesNotMatch(JSON.stringify(data)+renderMemoryContext(data,text),/钥匙|邻居/u);
    assert.equal(directMemoryAnswer(text,{memory:passage}),directMemoryAnswer(text,data));
    for(const second of ['我的薄纸来自纸厂。','我把薄纸铺平晾干。']) {
      const more={...result,evidence:[...result.evidence,{id:'p2',at:2,text:second}]};
      assert.equal(directMemoryAnswer(text,responseContext(more,null,new Set(),[],text)),null);
    }
    const reported={...result,evidence:[{id:'p',at:1,text:'我听说薄纸早就晾干。'}]};
    assert.equal(directMemoryAnswer(text,responseContext(reported,null,new Set(),[],text)),null);
    assert.equal(directMemoryAnswer(text,responseContext(result,null,new Set(['archive']),[],text)),null);
  }
});

test('two ranked complete sources can use uneven portions of the shared reader budget',()=>{
  const q='我之前画展的颜料和装框方式分别是什么？';
  const first='画展的颜料用的是'+ '朱红色混合石青和白垩'.repeat(13)+'。';
  const second='我的装框方式是悬挂式。'+'其余材料已经归档。'.repeat(22);
  const data={tentative:true,selectedSources:true,sourceOrder:'relevance',
    evidence:[{id:'a',at:1,quote:first},{id:'b',at:2,quote:second}]};
  const text=renderMemoryContext(data,q,220);
  assert.ok(text.includes(first) && text.includes('我的装框方式是悬挂式。'));
  assert.ok([...text].length<=220);
});
