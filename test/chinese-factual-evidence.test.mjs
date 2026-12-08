import test from 'node:test';
import assert from 'node:assert/strict';
import {focusedConversationFact} from '../lib/language/chinese-factual-evidence.js';
import {MemoryEngine} from '../lib/memory/engine.js';
import {factsForWrite} from '../lib/retrieval/selection.js';
import {renderMemoryContext} from '../lib/answer/presentation.js';
const evidence=(...quotes)=>quotes.map((quote,i)=>({id:String(i),quote}));

test('only the matching person, action and topic can yield a carried item',()=>{
  const q='放映活动由我负责带的东西是什么？',s='我们周末组织放映活动。班长带电池，我带三脚架。';
  const focus=focusedConversationFact(q,evidence(s));
  assert.deepEqual(focus,{quote:'我带三脚架',value:'三脚架'});
  assert.equal(focusedConversationFact('郊游由我负责带的东西是什么？',evidence(s)),null);
  assert.equal(focusedConversationFact(q,evidence(s,'放映活动这次我带投影仪。改由组长保管三脚架。')),null);
  assert.equal(focusedConversationFact(q,evidence('如果天气晴朗，我带三脚架。')),null);
});

test('an unambiguous state selects its colour, while an unrelated object remains unresolved',()=>{
  const entry='档案册有两种标记：用蓝色圆点标已经读完的夹页，用紫色圆点标待核对的夹页。';
  const q='档案册里已经看完的资料该用什么颜色？';
  assert.equal(focusedConversationFact(q,evidence(entry))?.value,'蓝色');
  assert.equal(focusedConversationFact('运送货物的联单已经看完了，给运单用什么颜色？',evidence(entry)),null);
  const r=renderMemoryContext({tentative:true,selectedSources:true,evidence:evidence(entry)},q,100);
  assert(r.includes('蓝色')&&!r.includes('紫色'));
  assert.equal(focusedConversationFact(q,evidence(entry,'如果我叫你看档案，提醒我收好紫色文件。')),null);
  assert.equal(focusedConversationFact('档案册一共有几件？',evidence(entry)),null);
});

test('an earlier amount requires two visible sources and the named change',t=>{
  const e=new MemoryEngine(':memory:');t.after(()=>e.close());
  const scope={role:'r',subject:'p',speaker:'p',audience:['p']};
  const one='我们去共享工位，原先商量每位分摊五十元。',two='场租也算进去以后，共享工位的分摊额改为每人七十元。';
  for(const [i,text] of [one,two].entries()){
    const w={...scope,id:'s'+i,at:i+1,text};e.write({...w,facts:factsForWrite(e,w,null),captureEpisodes:'conversation'});
  }
  const read={...scope,at:3,text:'场租还没有计入时，共享工位的分摊是多少钱一位？'};
  const hit=e.recall(read);assert.equal(hit.evidence[0].id,'s0');assert(hit.evidence[0].text.includes('五十元'));
  assert(!e.recall({...read,audience:['p','guest']}).evidence.some(h=>h.text.includes('五十元')));
  assert(!e.recall({...read,text:read.text.replace('场租','灯具费用')}).evidence.some(h=>h.id==='s0'&&h.text===hit.evidence[0].text));
  e.forget({...scope,id:'clear',at:4});
  assert.equal(e.recall({...read,at:5}).evidence.length,0);
});
