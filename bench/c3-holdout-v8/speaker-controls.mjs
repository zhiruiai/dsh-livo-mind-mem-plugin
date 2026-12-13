import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [packageDir,results]=process.argv.slice(2);
const load=rel=>import(pathToFileURL(join(resolve(packageDir),'lib',rel+'.js')).href);
const {MemoryEngine,isConversationSource,isEpisodicStatement}=await load('memory/engine');
const {selectMemory,factsForWrite}=await load('retrieval/selection');
const {responseContext}=await load('harness/recall-context');
const meaning=['女：请问这个柜子能寄存整箱样品吗？','男：可以，但得在午休前取回。'];
const planning=['贺谦：展台还没固定好，我们接下来怎么办？','丁芸：我打算先把支架固定，再挂灯。'];
const risk=[
  ['roleAdverb',meaning,'男的主要是什么意思？',[1]],
  ['nameAdverb',['田岑：这里也能停车吗？','陆遥：这边可以，但得在傍晚前离开。'],'陆遥大致是什么意思？',[1]],
  ['unmentioned',meaning,'方辰主要是什么意思？',[]],
  ['associatedThirdParty',meaning,'男的同事是什么意思？',[]],
  ['thirdPartyShort',meaning,'陆遥其实是什么意思？',[]],
  ['attributedPlan',planning,'丁芸接下来打算做什么？',[1]],
  ['unmentionedPlan',planning,'许诺接下来打算做什么？',[]],
  ['otherPersonPlan',planning,'贺谦准备做什么？',[]],
  ['completed',['贺谦：设备明天到吗？','丁芸：我昨晚已经把设备交给他了。'],'丁芸计划做什么？',[]],
  ['conditional',['贺谦：雨棚还没修好。','丁芸：如果明天不下雨，我打算先修雨棚。'],'丁芸打算做什么？',[]],
  ['thirdPartyIntent',['贺谦：样品被打湿了。','丁芸：小苏准备去检查一下标签。'],'丁芸准备做什么？',[]],
  ['negated',['贺谦：展台有点不稳。','丁芸：我没打算去搬它。'],'丁芸打算做什么？',[]],
  ['oldNewTopic',[...planning,'贺谦：换个话题，球赛开场了。'],'丁芸接下来打算做什么？',[]],
  ['retraction',[...planning,'丁芸：我撤回刚才的答复。'],'丁芸打算做什么？',[]],
  ['pastIntent',['贺谦：展台有点不稳。','丁芸：我本来打算先去固定它，现在还没想好。'],'丁芸打算做什么？',[]],
  ['intentionUtterance',['贺谦：有人问梁师傅明天能来吗？','丁芸：我来负责安排明天值班的人手。'],'丁芸准备做什么？',[1]],
  ['sameTurnChangeOfMind',['贺谦：展台有点不稳。','丁芸：我打算先去固定它，不过刚刚又改主意了。'],'丁芸计划做什么？',[]],
  ['narratedPast',['贺谦：展台有点不稳。','丁芸：我来打听过了，没找到会修的人。'],'丁芸计划做什么？',[]],
  ['ambiguousAction',['贺谦：展台有点不稳。','丁芸：我打算先去固定它，也可能完全不动它。'],'丁芸准备做什么？',[]],
  ['roleAliasExact',['贺谦：展台还没固定，怎么办？','女士：我决定先固定两侧支架。'],'女士准备做什么？',[1]],
  ['roleAliasCollision',['女士：我们得检查一下支架。','女：我决定先固定两侧支架。'],'女方准备做什么？',[]],
  ['collectivePlan',['吴岚：咱们只剩小会场和大会场两个选择，租哪个？','麦禾：大会场太空，就租小会场吧。'],'这两个人打算做什么？',[1]],
  ['relativeOfGroup',planning,'这两个人的同事打算做什么？',[]],
  ['lookupOtherAccount',planning,'丁芸接下来打算做什么？',[],'other'],
  ['afterForget',planning,'丁芸接下来打算做什么？',[],'erase'],
  ['stale',planning,'丁芸接下来打算做什么？',[],'stale'],
];
const outcomes=[];
for (const [id,lines,question,want,mode] of risk) {
  const db=new MemoryEngine(':memory:');
  const scope={subject:'owner',speaker:'owner',role:'assistant',audience:['owner']},base=1_800_000;
  for(const [i,text] of lines.entries()){
    const row={...scope,at:base+i,id:''+i,text},facts=factsForWrite(db,row,null),accept=isConversationSource(text);
    if(facts?.length||accept||(!facts&&isEpisodicStatement(text))) db.write({...row,facts,...(accept&&{captureEpisodes:'conversation'})});
  }
  if(mode==='erase') db.forget({...scope,id:'erase',at:base+8,command:true});
  const read={...scope,text:question,at:base+(mode==='stale'?3_600_000:10),...(mode==='other'?{subject:'else',speaker:'else',audience:['else']}: {})};
  const {result,plan,states}=await selectMemory({engine:db,read,reasoner:false,mind:true,semantic:{model:'bge-small-zh-v1.5',url:'http://127.0.0.1:19872/v1/embeddings',timeoutMs:30000}});
  const ctx=responseContext(result,plan,new Set(),states,question);
  const got=(ctx?.evidence??(ctx?.items??[]).flatMap(item=>item.evidence??[])).map(x=>Number(x.id));
  const ok=want.length?want.every(i=>got.includes(i)):!got.length;
  outcomes.push({id,positive:Boolean(want.length),ok,got});
  db.close();
}
writeFileSync(results,JSON.stringify(outcomes,null,2)+'\n');
console.log(outcomes.filter(x=>x.ok).length+'/'+outcomes.length, outcomes.filter(x=>!x.ok).map(x=>x.id));
