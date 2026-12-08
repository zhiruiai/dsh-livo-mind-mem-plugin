import test from 'node:test';
import assert from 'node:assert/strict';
import {directMemoryAnswer,recoverMemoryAnswer} from '../lib/answer/answer-check.js';
import {renderMemoryContext} from '../lib/answer/presentation.js';

const retrieved=(...quotes)=>({tentative:true,evidence:quotes.map((quote,i)=>({id:'user-source-'+i,quote}))});
const materials='我的笔记《木刻展材料清单》：椴木板、油墨、棉纸。';
const question='木刻展的材料清单包括哪些？';

test('an explicit owned document field remains intact across the reader and host answer paths',()=>{
  for (const data of [retrieved(materials),{memory:materials}]) {
    assert.equal(directMemoryAnswer(question,data),'椴木板、油墨、棉纸。');
    assert.equal(recoverMemoryAnswer('只要棉纸。',question,data),'椴木板、油墨、棉纸。');
  }
  assert.match(renderMemoryContext(retrieved(materials),question),/椴木板、油墨、棉纸/u);
  const archived='我的日历《蓝晒作品送审》：我的投稿标题为“海岸图谱！”。开始：2026-03-02 10:00:00；结束：2026-03-02 11:00:00。';
  assert.equal(directMemoryAnswer('蓝晒作品的投稿标题是什么？',retrieved(archived)),'海岸图谱！');
  assert.equal(directMemoryAnswer('蓝晒作品送审的文件名是什么？',retrieved('我的日志《蓝晒作品送审》：会后提交《展品目录》PDF。')),'《展品目录》PDF。');
});

test('a missing receipt, stale or conflicting field, different question, and unrelated document fall back',()=>{
  const refusal=[
    [question,retrieved(materials,'我的备忘录《木刻展材料清单》：铅笔、卷尺。')],
    [question,retrieved('我的笔记《木刻展材料清单》：暂定椴木板、油墨。')],
    [question,{tentative:true,evidence:[{quote:materials}]}],
    [question,{items:[{action:'adapt',kind:'episode',value:materials,evidence:[{id:'s'}]}]}],
    ['木刻展需要哪三种关键词？',retrieved('我的笔记《木刻展关键词》：山区、河流。')],
    ['木刻展的标题是什么意思？',retrieved('我的日志《木刻展》：标题是“年轮”。')],
    ['星图的材料清单包括哪些？',retrieved(materials)],
    [question,retrieved('朋友的笔记《木刻展材料清单》：椴木板、油墨。')],
    ['木刻展的关键词有哪些？',retrieved('我的笔记《木刻展关键词》：掌纹、密码。')]
  ];
  for (const [q,data] of refusal) assert.equal(directMemoryAnswer(q,data),null,q);
});
