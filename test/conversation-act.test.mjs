import test from 'node:test';
import {MemoryEngine, extractFacts} from '../lib/memory/engine.js';
import {responseContext} from '../lib/harness/plugin.js';
import {directMemoryAnswer} from '../lib/answer/answer-check.js';
import assert from 'node:assert/strict';
import {realizeConversationAct as say,mentionsCueInsteadOfInvoking as veto} from '../lib/language/conversation-act.js';

test('a request to ask me becomes a real second-person or object question',()=>{
  assert.equal(say('先问我现在最想整理什么'),'你现在最想整理什么？');
  assert.equal(say('我希望你能先问我下次愿意先试哪种版式。'),'你下次愿意先试哪种版式？');
  assert.equal(say('你就只问我导轨上的白线朝哪个方向。'),'导轨上的白线朝哪个方向？');
  assert.equal(say('请你问问我是否打算把短文分成两段？'),'你打算把短文分成两段吗？');
  assert.equal(say('问我我的草图里哪条线最显眼。'),'你的草图里哪条线最显眼？');
});
test('a directive to prompt the user is enacted, preserving requested qualifiers',()=>{
  assert.equal(say('先请我说出一个今天想做的小调整。'),'请你说出一个今天想做的小调整。');
  assert.equal(say('请你让我列出两段最舍不得删去的旁白。'),'请你列出两段最舍不得删去的旁白。');
  assert.equal(say('邀请我用一句话描述我自己的想法。'),'请你用一句话描述你自己的想法。');
  assert.equal(say('陪我比较两种落款的语气。'),'我们一起比较两种落款的语气。');
  for(const v of ['整个过程交给你了','先问我合同','如果我愿意就问我手里的卡片是什么颜色','同事说请我列出三个标题',
    '先替我预约会面','请我说出银行卡密码','问我想转账给谁','请我先删除设备中的记录','问我该选哪种格式，然后帮我发布结果','先问我你现在想把哪个提纲发给对方','让你帮我回复邮件']) assert.equal(say(v),null,v);
});
test('literal invocation, reported use, discussion, denial and current change remain distinct',()=>{
  const cue='胶卷盒扣好了';
  for(const text of [cue+'。','刚才朋友说别紧张，我的胶卷盒扣好了。','按我们约定，我说“胶卷盒扣好了”。']) assert.equal(veto(text,cue),false,text);
  for(const text of ['同学发来一句“胶卷盒扣好了”，我该回他什么？','“胶卷盒扣好了”这句话是什么意思？','“胶卷盒扣好了”。','如果有人说胶卷盒扣好了，应该怎么回答？',
    '胶卷盒还没扣好。','胶卷盒扣好了，但这次不要按之前的约定。','胶卷盒扣好了，我只想换个话题。']) assert.equal(veto(text,cue),true,text);
  assert.equal(veto('她已经调整好打印位置了。','我已经调整好打印位置了'),true);
  assert.equal(veto('胶卷盒扣好了，帮我给表姐写贺卡。',cue),true);
  assert.equal(veto('陆师傅说胶卷盒扣好了。',cue),true);
  assert.equal(veto('我在想晚饭吃什么。',cue),false);
});
test('a named first-person cue after a preamble carries the requested speech act to a fresh turn',t=>{
  const db=new MemoryEngine(':memory:');
  t.after(()=>db.close());
  const scope={role:'editor',subject:'lin',audience:['lin'],speaker:'lin'};
  const notes=[
    ['翻开草稿要慢一点。下次我说「折角朝上」，你就问我哪一段最想重读。','折角朝上','哪一段最想重读？'],
    ['我写散文有个小习惯。我发“墨水干了”时，请你向我征集一个我想保留的标题。','墨水干了','请告诉我一个你想保留的标题。'],
    ['当我说“翻到扉页”，请你只问我一句“你准备选哪个笔名？”','翻到扉页','你准备选哪个笔名？'],
  ];
  for(const [i,[text,cue,answer]] of notes.entries()){
    const r=db.write({...scope,id:'source'+i,at:i+1,text,captureEpisodes:'conversation'});
    assert.equal(r.stored,1);
    const query=cue+'。';
    const result=db.recall({...scope,at:10,text:query});
    assert.equal(result.literalTrigger,true);
    assert.equal(directMemoryAnswer(query,responseContext(result,null,new Set(),[],query)),answer);
  }
  for(const text of ['以前是这样。下次我说“折角朝上”，你就问我什么标题。',
    '只限今天。下次我说“折角朝上”，你就问我什么标题。','同事说“折角朝上”，你就问我哪一段。',
    '我说“折角朝上”时，你会问我哪一段吗？','假设我说“翻到扉页”，请你问我一句“要谁的笔名？”']){
    assert.ok(!extractFacts(text).some(f=>f.kind==='commitment'),text);
  }
});
