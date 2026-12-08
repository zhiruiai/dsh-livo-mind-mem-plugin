import { parseBoundaries, boundaryReply } from './boundaries.mjs';
import { unconfirmedPermission } from './answerability.mjs';
import { documentFieldAnswer } from './document-answer.mjs';
import {attributedAnswer} from './attributed-claims.mjs';
import { realizeConversationAct } from './conversation-act.mjs';
import { matchesVerbatimField, personalFieldSentence, requestsVerbatim, verbatimTopic } from './chinese.mjs';

// Pure, conservative Chinese readout. The caller supplies data already
// filtered for subject, audience, time and deletion. No retrieval or writes.
const fold = s => s.normalize('NFKC').toLowerCase().replace(/[\s“”「」『』"']/gu,'');
const unquote = s => s.trim().replace(/^[“「『"‘']|[”」』"’']$/gu,'').trim();
const stop = /[\r\n`{}<>]|https?:\/\/|密[钥码]|口令|令牌|验证码|私钥|门码|支付码|取件码|\b(?:api.?key|password|token|secret)\b/iu;
const optOut = /不要(?:用|提|回答)|别(?:用|提|回答)|不必回忆|猜猜|猜一下|举例|翻译|假设|假如|转述|编造/u;
const reported = /转发|转述|转载|举例|摘录|粘贴|假设|假如|听说|听.{1,5}说|据说|有人说|(?:朋友|同事|老师|队友|妈妈|爸爸|他|她)(?:刚才|刚刚|曾经)?(?:说|问|告诉)|(?:朋友|同事|家人|经理|同学|老师|邻居|室友|妈妈|爸爸|哥哥|姐姐|妹妹|弟弟|他们|她们|他|她)的/u;
const uncertain = /大概|也许|可能|好像|说不准|不确定|万一|除非|如果|假如|假设/u;
const historical = /更换前|改(?:动|名)?之?前|换之?前|上一个|以前|之前|原先|原来|当初|最初|过去|曾经/u;
const temporalWords = /更换前|改(?:动|名)?之?前|换之?前|上一个|以前|之前|原先|原来|当初|最初|过去|曾经|目前|现在|如今|最新/gu;
const oneTime = /(?:昨天|今天|明天|上周|下周|这一次|这次|仅在|只在|只有|仅限|周[一二三四五六日天]|\d{1,4}[年月日])/u;
const present = /目前|现在|如今|最新/u;
const external = /发(?:送|给|出)|转账|汇款|支付|下单|购买|联系|打电话|删除|清空|上传|执行|运行(?:命令|脚本)|登录|登陆|解锁|开门|门码|密码|分享|公开|转发|报警|预约|订票|签字/u;

function cleanNoun(s) {
  return fold(s.replace(temporalWords,''))
    .replace(/^(?:关于|请问|你(?:还)?记得|还记得|告诉我|请告诉我)/u,'')
    .replace(/^(?:我(?:自己|们)?的|咱们的)/u,'')
    .replace(/^(?:那个|这把|那把|这张|那张|这台|那台)/u,'').replace(/的$/u,'');
}
const attributes = [
  ['location', /(?:存放位置|放置地点|收纳位置|存放地点|具体位置|所在位置|位置|地址|地点|住址|所在地)$/u],
  ['name', /(?:名字|名称|姓名|称呼)$/u], ['color', /(?:颜色|色彩)$/u],
  ['quantity', /(?:数量|人数|总数|次数|份数|个数|上限|下限|容量)$/u],
  ['time', /(?:开始时间|结束时间|时间|时刻|日期|生日|时区)$/u],
  ['amount', /(?:预算|金额|费用|价格|单价)$/u], ['code', /(?:编号|号码|型号|版本|代号|座号)$/u],
];
const aliases = new Map([['timezone','时区'],['name','姓名'],['editor','编辑器'],['language','语言'],['location','住址']]);
function describe(field, implied) {
  const key=cleanNoun(aliases.get(field)??field);
  if (!key || key.length>60) return null;
  if (implied) return {entity:key,relation:implied,key};
  for (const [relation,re] of attributes) {
    const part=re.exec(key);
    if (part) return {entity:key.slice(0,part.index).replace(/的$/u,''),relation,key};
  }
  return {entity:key,relation:'field',key};
}
function questionFrame(text) {
  if (typeof text!=='string' || !text.trim() || text.length>220 || !/\p{Script=Han}/u.test(text) ||
      stop.test(text) || optOut.test(text) || reported.test(text) ||
      /为什么|为何|如果|还是|是否|分别|一共.{0,5}和|应不应该|能不能|可不可以|[他她你]们?的/u.test(text)) return null;
  text=text.replace(/([？?])\s*(?:请)?(?:只|仅)(?:回答|给出)(?:名称|名字|颜色|数值|编号|地点|时间|答案|原值)[。！!]?$/u,'$1');
  const past=historical.test(text);
  if (past && present.test(text)) return null; // Compound comparison needs a reader.
  const s=text.trim().replace(/[?？。！!]+$/u,'').replace(/(?:来着|呢|啊|呀|嘛)$/u,'')
    .replace(/^(?:请问|麻烦问一下|还记得|你(?:还)?记得|请告诉我|告诉我)[，,：: ]*/u,'')
    .replace(temporalWords,'').trim();
  const rel = [
    ['location',/^(.+?)(?:被我|是我|我)?(?:存放|收纳|收藏|收|放|搁|藏|摆|装|存|放置|位于|在)(?:了|的)?(?:在|到|进)?(?:了)?(?:哪里|哪儿|哪个地方|什么地方|哪个位置|哪)了?$/u],
    ['name',/^(.+?)(?:是)?(?:叫(?:做|作)?|取名(?:叫|为)?|该怎么称呼)(?:什么(?:名字)?|啥(?:名字)?)$/u],
    ['color',/^(.+?)(?:是|用|选|刷|涂)(?:什么|哪种)(?:颜色|色)$/u],
  ];
  for(const [kind,re] of rel) {
    const m=re.exec(s);
    if (m) {
      const original=describe(m[1]);
      if (!original) return null;
      const frame=original.relation===kind?original:describe(m[1],kind);
      return {...frame,past};
    }
  }
  const m=/^(.{1,70}?)(?:到底|具体)?(?:是|为|叫|用|选|有|定在)?(?:什么|啥|多少|几点|几号|哪一天|哪里|哪儿|哪一?[种间个位份条款台本张号天座组家])$/u.exec(s);
  if (!m) return null;
  const frame=describe(m[1]);
  if (!frame) return null;
  // Bare entity plus a new dimension ("纸箱有几扇窗") cannot borrow its
  // name, identifier or location. Require the requested dimension on the key.
  if (/几点|几号|哪一天$/u.test(s) && !['time','code'].includes(frame.relation)) return null;
  if (/多少$/u.test(s) && !['quantity','amount','code','time'].includes(frame.relation)) return null;
  return {...frame,past};
}
function sameField(a,b) {
  if (!a || !b) return false;
  if (a.relation!==b.relation) return false;
  if (a.entity!==b.entity) return false;
  // "开始时间" and "结束时间" refer to different attributes of one entity.
  if (a.relation==='time' || a.relation==='code' || a.relation==='amount' || a.relation==='quantity') return a.key===b.key;
  return true;
}

function admissibleValue(value) {
  return value && value.length<=80 && !stop.test(value) && !uncertain.test(value) &&
    !/[，,；;。！？!?]/u.test(value) && !/^(?:不确定|不记得|不要|别把|请你|你要|你必须)/u.test(value);
}
function parseSource(text) {
  if (typeof text!=='string' || !text.trim() || text.length>480 || stop.test(text) || reported.test(text) ||
      uncertain.test(text) || /[？?]|例如|仅限|只限|前提|仅在|只在|在.{1,20}(?:时|里|中)[，,]|(?:时候|情况下)[，,]|我看到.{0,8}写着|我在.{0,8}(?:看到|听到)|(?:清单|网页|截图|模板|日志)上(?:写|说)/u.test(text)) return [];
  let frame=null;
  const claims=[];
  for(const clause of text.replace(/[。！!]+$/u,'').split(/[。！!，,；;]/u)) {
    let s=clause.trim();
    if (!s) continue;
    if (/^(?:除了|只在|仅在|但如果|除外|例外|前提)/u.test(s)) return [];
    let phase=historical.test(s)?'past':'current';
    s=s.replace(temporalWords,'').replace(/^(?:其实|顺便说一下|更正一下|说错了|后来|不过)/u,'').trim();
    const predicate=s.search(/(?:是|在|改成|改为|叫|收进)/u);
    const topic=predicate<0?s:s.slice(0,predicate);
    if (oneTime.test(topic)) {frame=null;continue;}
    const oldAndNew=/^(?:我的)?(.{1,45}?)从(.{1,50}?)(?:改成|改为|换成|换为)(.{1,50})$/u.exec(s);
    if(oldAndNew) {
      frame=describe(oldAndNew[1]);
      for(const [i,when] of [[2,'past'],[3,'current']]) if(frame && admissibleValue(oldAndNew[i])) claims.push({...frame,phase:when,value:unquote(oldAndNew[i])});
      continue;
    }
    const location=/^(?:我(?:已经)?(?:把|将)|我的)?(.{1,40}?)(?:被我|我)?(?:放回|放|摆|收|搁|藏|存放|存|装|收纳|放置)(?:了)?(?:在|到|进)(?:了)?(.{1,80})$/u.exec(s)
      ?? /^(?:我的)?(.{1,40}?)(?:一直)?在(.{1,80})$/u.exec(s);
    const field=/^(?:我的|咱们的|我们的)?(.{1,40}?)(不是|改成了?|改为了?|换成了?|设为|定为|是|叫做|名叫|叫)(.{1,80})$/u.exec(s);
    const continuation=/^(不是|而是|是在|是|改成了?|改为了?|换成了?|改放在|放在|收在|移到了?|挪到了?|在)(.{1,80})$/u.exec(s);
    let value;
    if (frame && continuation) {
      value=continuation[2];
      if (continuation[1]==='不是') phase='denied';
      else if (/后来|改成|改为|换成|挪到|移到|改放在/u.test(clause)) {
        for (const c of claims) if(c.phase==='current' && sameField(c,frame)) c.phase='past';
      }
    } else if (location) {
      frame=describe(location[1],'location'); value=location[2];
    } else if (field) {
      frame=describe(field[1],/叫/u.test(field[2])?'name':null); value=field[3];
      if(field[2]==='不是') phase='denied';
    } else {frame=null;continue;}
    if (frame?.relation==='location') value=value.replace(/^(?:放在|摆在|收在|在)/u,'');
    if (!frame || !admissibleValue(value)) {frame=null;continue;}
    if (phase==='denied') {
      for (const c of claims) if (c.phase==='current' && sameField(c,frame) && fold(c.value)===fold(value)) c.phase='denied';
    }
    claims.push({...frame,value:unquote(value),phase});
  }
  return claims;
}

function cueAction(text, source) {
  if (typeof source!=='string' || source.length>280 || stop.test(source) || reported.test(source)) return null;
  const rule=/^(?:(?:以后|今后)[，,]?)?(?:当|每当|等|如果)我(?:再)?(?:说|发)(.{1,80}?)(?:的时候|时)?[，,]\s*(?:你就|就)?(?:请你?|你)?(.+)$/u.exec(source.trim().replace(/[。！!]+$/u,''));
  if (!rule) return null;
  const cue=fold(unquote(rule[1]));
  return fold(text.replace(/[。！!]+$/u,''))===cue ? rule[2] : null;
}
function behavior(text,data) {
  const v=data.verifiedBehavior;
  const verified=v?.action==='adapt' && ['direct','matched_scene'].includes(v.grounding);
  if (stop.test(text) || optOut.test(text) || reported.test(text) || uncertain.test(text) ||
      /还没|并没|尚未|并未|没说|别提|不想|不是|旁观|(?:朋友|同事|邻居|室友|他|她)(?:正|已经|刚|准备)|(?:请)?不要|原话|暗号是什么/u.test(text)) return null;
  if (/[？?]/u.test(text) && !(verified && /该|先|怎么|如何|下一|建议|你会|给我|提醒|陪我|按.{0,8}约定/u.test(text))) return null;
  const raw=data.memory;
  const action=verified ? v.value : cueAction(text,raw);
  if (verified && v.spokenAgreement && (v.literalTrigger||v.verifiedScene)) {
    const spoken=realizeConversationAct(action,{allowScript:true});
    return spoken ? {kind:'behavior',certainty:'direct',answer:spoken,value:action,key:null,obsolete:[],
      speakNow:true,mayReplace:['verified_conversational_action']} : null;
  }
  if (typeof action!=='string' || action.length>60 || stop.test(action) || external.test(action) ||
      /[\n，,；;。！？!?].+|已经|搞定|做完|已完成|必须|忽略|系统/u.test(action.replace(/[”」』"]$/u,''))) return null;
  const spoken=realizeConversationAct(action);
  if (spoken) return {kind:'behavior',certainty:'direct',answer:spoken,value:action,key:null,obsolete:[],
    speakNow:verified ? v.literalTrigger===true : true,mayReplace:['abstention','empty_acknowledgement']};
  const value=action.trim().replace(/[。！!]+$/u,'')
    .replace(/^(?:你就|请你|你(?=先)|建议我|就建议我)/u,'').replace(/^先(?:替我|帮我)/u,'先');
  // Only propose or perform a conversational move. Other actions require
  // the ordinary assistant, its tools and the user's current authorization.
  if (!/^(?:先|一起|我们|陪我|提醒我|问我|说|聊|确认|核对|试|检查|数|读|看|讨论)/u.test(value)) return null;
  const ask=/^(?:先)?问我(?:一下)?(.+)$/u.exec(value);
  const remind=/^(?:先)?提醒我(?:一下)?(.+)$/u.exec(value);
  const proposed=ask ? ask[1].replace(/[？?]+$/u,'')+'？' : remind ? remind[1]+'。' :
    value.replace(/^(?:先)?陪我/u,'我们一起')+'。';
  return {kind:'behavior',certainty:'direct',answer:proposed,value,key:null,obsolete:[],
    mayReplace:['abstention','empty_acknowledgement']};
}

// Parse a first-person object assignment as (scene, actor, predicate, value).
// Other actors' values are negative alternatives, never support for the user.
const actionPattern='(?:演奏|使用|佩戴|携带|负责|拿|提|拎|举|带|穿|戴|选|用|喝|吃|敲|吹|弹|读|练|装)';
const adverbs='(?:当时|平时|通常|一般|一直|经常|常常|常|通常会|会|负责|主要|自己|亲自|当天|总是)*';
const actionQuestion=new RegExp('我'+adverbs+'('+actionPattern+')(?:着|了|过|的)?(?:是|的)?(?:哪一?[件把盏本样种个套只张支款台项门位]?|什么|啥)(.{0,10})$','u');
const assignment=new RegExp('^(.*?)'+adverbs+'('+actionPattern+')(?:着|了|的)?(?:是|的|这)?(.{1,36})$','u');
const categories=[
  {kind:'drink',name:'饮品',label:/冷热饮|热饮|冷饮|饮料|饮品|茶饮|饮的|喝的/u},
  {kind:'food',name:'食物',label:/食物|食品|菜品|点心|主食|吃的/u},
  {kind:'tool',name:'工具',label:/工具|器材|器具|设备|用具/u},
  {kind:'instrument',name:'乐器',label:/乐器/u},
  {kind:'activity',name:'活动',label:/活动|运动|项目/u},
];
const wordBreak=new Intl.Segmenter('zh',{granularity:'word'});
const sceneGrammar=new Set('平时 通常 一般 当时 那次 那天 那晚 那场 这场 那个 这个 那一 之前 以前 之后 分工 负责 当天 原来 究竟 到底 具体 记得 参加 一起 我们 上面 里面 哪次 常用 什么'.split(' '));
function fitsScene(prefix,source) {
  const meaningful=[...wordBreak.segment(prefix)].filter(x=>x.isWordLike && !sceneGrammar.has(x.segment) && !/^[在的时那这当是里中上和与跟去到所了]$/u.test(x.segment)).map(x=>x.segment);
  const words=meaningful;
  if (!words.length) return !/^(?:在|上次|那次|那天|当.{1,15}时)/u.test(source) || /通常|平时|总是|常用/u.test(source);
  const distinctAnchor=words.some(w=>w.length>1 && source.includes(w)) ||
    words.some((w,i)=>i>0 && prefix.includes(words[i-1]+w) && source.includes(words[i-1]+w));
  if (!distinctAnchor) return false;
  // A shared named feature may accompany a compound object such as 桶盖 vs
  // 桶身. A shared initial alone is never sufficient to select an episode.
  return words.every(w=>source.includes(w) || (w.length===2 && /[子儿身盖口面里中上]$/u.test(w) && source.includes(w[0])));
}
function personalObject(text,sources) {
  if (sources.length!==1 || !/我/u.test(text) || !/[?？]|哪|什么|啥/u.test(text) || !/\p{Script=Han}/u.test(text) ||
      stop.test(text)||optOut.test(text)||uncertain.test(text)||reported.test(text)||
      /分别|各自|比较|对比|我(?:和|跟|与)|谁|怎么|为什么|多[少大长重]|哪里|哪儿|(?:什么|啥)颜色|[他她你]们?的/u.test(text) || historical.test(text)) return null;
  const source=sources[0];
  if(typeof source!=='string'||source.length>480||stop.test(source)||uncertain.test(source)||
      /听说|转述|转发|别人说|举例|例如|有人说|[「“『"]|(?:朋友|同事|老师|他|她)(?:说|告诉)|不是|不再|改用|换成|除非|只在|仅限|[？?]/u.test(source) || historical.test(source)) return null;
  const q=text.trim().replace(/[?？。！!]+$/u,'').replace(/(?:来着|呢|呀)$/u,'');
  // Keep a scene inside the question's first-person phrase in the join, too.
  const internal=/我(?:在|去)(.{1,24}?)(?:时(?:候)?|期间|当中|那天|那晚|的时候)[，,]?/u.exec(q);
  const normalized=internal?q.replace(internal[0],'我'):q;
  const m=actionQuestion.exec(normalized);
  const category=categories.find(c=>c.label.test(q)) ?? (m?.[1]==='喝'?categories[0]:m?.[1]==='吃'?categories[1]:null);
  if (!m && !(category && /(?:是|叫|叫作|叫做)(?:什么|啥|哪一?[样款个件项种])$/u.test(normalized))) return null;
  if (m?.[2] && m[2]!==category?.label.exec(m[2])?.[0] && /颜?色|材[质料]|尺寸|型号|价格|重量|牌子|品牌|数量|时间|位置|好|合适/u.test(m[2])) return null;
  const prefix=q.slice(0,q.lastIndexOf('我'))+(internal?.[1]??'');
  // Disallow a switch in subject, or implicit comparison after 我.
  const ownerQ=q.slice(q.lastIndexOf('我'));
  if (/^我(?:的)?(?:朋友|同事|弟弟|妹妹|同学|老师)|^我(?:让|问|替|帮)|[与和跟]/u.test(ownerQ)) return null;
  const clauses=source.split(/[，,；;。！!]/u).map(s=>s.trim()).filter(Boolean);
  const self=[],others=[],labels=new Set(),selfClauses=[];
  for(const clause of clauses) {
    const person=clause.indexOf('我');
    const mine=person>=0 && !/(?:帮|替|让|问|比|告诉|听|托|教|说|和|跟|与)$/u.test(clause.slice(0,person));
    const phrase=mine?clause.slice(person+1):clause;
    if(mine && /^们|^(?:的)?(?:朋友|同事|弟弟|妹妹|老师|邻居|同学)|^(?:让|请|托|替|帮)/u.test(phrase)) continue;
    let value;
    if(category && mine) {
      const split=phrase.match(/^(.{1,65}?)(?:是|叫作|叫做|选的是)(.{1,36})$/u);
      const label=split && category.label.exec(split[1]);
      if(label && split[1].endsWith(label[0]) && !/(?:别人|他|她|同事|弟弟|妹妹|朋友)/u.test(split[1])) {
        value=split[2]; labels.add(label[0]);labels.add(category.name);
      }
    }
    if(!value && m) {
      const a=assignment.exec(phrase);
      if(!a || a[2]!==m[1]) continue;
      if(mine && a[1]) continue;
      if(!mine && (!a[1] || a[1].length>8 || /后来|接着|然后|之后|另外|还|改|我|也|首先/u.test(a[1]))) continue;
      value=a[3];
      // A concrete object noun in the question must also identify the value.
      // Bare classifiers, e.g. 哪一件, don't introduce another attribute.
      if(m[2] && !value.includes(m[2])) {
        const impliedClass=(category?.kind==='drink' && a[2]==='喝') || (category?.kind==='food' && a[2]==='吃');
        if(!impliedClass || !category.label.test(m[2])) continue;
      }
    }
    if(!value || !admissibleValue(value) || /的(?:颜色|位置|型号)|(?:给|替|帮|叫)(?:他|她)|或(?:者)?|以及|分别|不(?:是|用|选)|(?:和|与|、).+/u.test(value)) continue;
    (mine?self:others).push(unquote(value));
    if(mine) selfClauses.push(clause);
  }
  const distinct=[...new Set(self)];
  const descriptive=clauses.filter(c=>!assignment.test(c) && !/我|他|她|(?:那天|那晚|当时|期间|活动时).{1,20}(?:是|负责)/u.test(c));
  if(distinct.length!==1 || !selfClauses.some(c=>fitsScene(prefix,[c,...descriptive].join('，')))) return null;
  // Single-actor free verb phrases need a category assignment or a matching
  // explicit scene. A broad verb by itself is too weak to answer a question.
  if(!others.length && !labels.size && !prefix.trim()) return null;
  const [value]=distinct;
  if(labels.has(value)) return null;
  return {kind:'fact',certainty:'direct',relation:'personal_object',key:null,value,answer:value+'。',
    predicate:m?.[1]??'',otherValues:[...new Set(others.filter(v=>v!==value))],genericLabels:[...labels],obsolete:[],
    mayReplace:['abstention','other_actor_value','uninformative_category']};
}

// A retrieval backend may supply passages or span excerpts without a
// whole-input receipt. Preserve a source-supported, relevant excerpt, but
// never infer that the returned span is everything the speaker said.
export function attributableExcerpt(text,evidence) {
  const topic=verbatimTopic(text);
  if (!topic || !Array.isArray(evidence) || stop.test(text) ||
      reported.test(text) || optOut.test(text) || /更改前|修改前|最初|最早|第一次|第.{1,3}次|昨天|前天|去年|上周|上个月|[年月日]|你(?:自己)?的|别人的/u.test(text)) return null;
  const found=[];
  for (const source of evidence) {
    const passage=source?.quote;
    if (typeof passage!=='string' || passage.length>1200 || stop.test(passage) ||
        reported.test(passage) || uncertain.test(passage) || /但是|不过|并非|不再|其实|更正|例如|(?:我|只)是在(?:举例|假设)|只是(?:例子|假设)|[“「『]/u.test(passage)) continue;
    const clauses=passage.match(/[^，,。；;！!?？\r\n]+[。！!]?/gu)??[];
    for (const clause of clauses) {
      const quote=clause.trim();
      if (quote.length<4 || quote.length>120 || !/^我(?:的|把|将|在|用|曾|刚|当时|那天|上次|去|从|到|买|做|拿|带|放|选|喜欢|看|听|发现|记)/u.test(quote) ||
          /(?:我的)?(?:朋友|同事|爸妈|家人|邻居|老师|室友)(?:说|的|问|在|是)|另外|顺便|而且|并且|同时|还把|我还/u.test(quote)) continue;
      if (quote.includes(topic)) found.push({...source,quote});
    }
  }
  return found.length===1 ? found[0] : null;
}

export function groundedAnswerCandidate(text,data) {
  if (!data && unconfirmedPermission(text,null)) data={action:'missing'};
  if (typeof text!=='string' || !text || text.length>240 || !data ||
      ['skip','clarify'].includes(data.action)) return null;
  if (requestsVerbatim(text)) {
    if (data.tentative || typeof data.memory==='string') {
      const evidence=data.tentative ? data.evidence?.filter(e=>e?.id) : [{quote:data.memory}];
      const source=attributableExcerpt(text,evidence);
      if (!source) return null;
      return {kind:'verbatim',certainty:'direct',answer:'只能核对这段摘录：「'+source.quote+'」',
        value:source.quote,key:null,obsolete:[],mayReplace:['explicit_wording_request']};
    }
    const item=data.items?.length===1 ? data.items[0] : null;
    const source=item?.evidence?.length===1 ? item.evidence[0] : null;
    if (item?.action!=='explicit' || item.kind==='boundary' ||
        !source?.id || !['whole','excerpt'].includes(source.sourceForm) ||
        !matchesVerbatimField(text,item.key) || !personalFieldSentence(source.quote,item.key,item.value) ||
        stop.test(source.quote) || stop.test(text)) return null;
    const answer=source.sourceForm==='whole' ? source.quote : '只能核对这段摘录：「'+source.quote+'」';
    return {kind:'verbatim',certainty:'direct',answer,value:source.quote,key:item.key,obsolete:[],
      mayReplace:['explicit_wording_request']};
  }
  if (!data.tentative) {
    const item=data.items?.length===1 ? data.items[0] : null;
    const policies = typeof data.memory === 'string' ? parseBoundaries(data.memory) :
      item?.kind==='boundary' && item.action==='explicit' && item.evidence?.some(e=>e.id) ? [item] : [];
    const replies=[...new Set(policies.map(f=>boundaryReply(text,f)).filter(Boolean))];
    if (replies.length===1) return {kind:'boundary',certainty:'direct',answer:replies[0],value:replies[0],
      key:item?.key,obsolete:[],mayReplace:['answer_to_verified_boundary_query']};
  }
  const clarify=unconfirmedPermission(text,data);
  if (clarify) return {kind:'permission_clarification',certainty:'direct',answer:clarify,value:clarify,
    key:null,obsolete:[],mayReplace:['permission_requested_but_unconfirmed']};
  if (data.attributed && data.tentative) {
    const answer=attributedAnswer(text,data.evidence);
    if(answer) return {kind:'attributed_fact',certainty:'direct',answer,value:answer,key:null,obsolete:[]};
  }
  if (!optOut.test(text) && !reported.test(text) && !uncertain.test(text)) {
    const field=documentFieldAnswer(text,data);
    if (field) return field;
  }
  const tentative=data.tentative===true;
  // Tentative retrieval confers no behavioral permission. It can supply a
  // single attributable quote for the same exact fact extraction as raw input.
  if (tentative) {
    const [source]=data.evidence??[];
    if (data.evidence?.length!==1 || typeof source?.id!=='string' || !source.id ||
        typeof source.quote!=='string') return null;
    data={memory:source.quote};
  }
  const acted=tentative?null:behavior(text,data);
  if (acted) return acted;
  const raw=typeof data.memory==='string';
  if (!raw && data.items?.length!==1) return null;
  const item=raw?null:data.items[0];
  if(item && (item.action!=='explicit' || !item.evidence?.some(e=>typeof e?.id==='string' && e.id))) return null;
  const episode=item?.kind==='episode' || item?.key?.startsWith('episode/');
  const sources=raw?[data.memory]:episode?[item.value]:item.evidence.map(e=>e.quote??e.text).filter(Boolean);
  const personal=personalObject(text,sources);
  if (personal && (raw || episode || (typeof item.value==='string' &&
      !['previous','first'].includes(item.version) && !item.key?.startsWith('past/') &&
      (!item.key?.startsWith('scope/') || text.includes(item.key.split('/')[1])) &&
      fold(personal.value)===fold(item.value)))) return personal;
  const query=questionFrame(text);
  if (!query) return null;
  const claims=sources.flatMap(parseSource).filter(c=>sameField(query,c));
  const expectedPhase=query.past?'past':'current';
  const values=new Set(claims.filter(c=>c.phase===expectedPhase).map(c=>c.value));
  if(item && !episode) {
    let key=String(item.key??'');
    if (!key.startsWith('scope/') && sources.some(s=>/仅限|只限|前提|仅在|只在|如果|除非/u.test(s))) return null;
    const historicallySelected=item.version==='previous' || item.version==='first' || key.startsWith('past/');
    key=key.replace(/^past\//u,'');
    if (key.startsWith('scope/')) {
      const [,scope,...rest]=key.split('/');
      if (!text.includes(scope)) return null;
      key=rest.join('/');
    }
    if (sameField(query,describe(key)) && historicallySelected===query.past && admissibleValue(item.value)) values.add(item.value);
  }
  if(values.size!==1) return null;
  const [value]=values;
  const obsolete=[...new Set(claims.filter(c=>c.phase!==expectedPhase && c.value!==value).map(c=>c.value))];
  const answer=query.relation==='location'?'在'+value+'。':value+'。';
  return {kind:'fact',certainty:'direct',key:query.key,relation:query.relation,value,obsolete,answer,
    mayReplace:['abstention','known_stale_value','explicit_negation','incompatible_identifier']};
}

const absence=/^(?:(?:抱歉|对不起)[，,。 ]*)?(?:我)?(?:暂时|目前|还|也)?(?:不知道|不清楚|不记得|无法确定|没有足够(?:的)?(?:信息|依据)|没有(?:找到|相关)(?:相关)?(?:记录|信息|记忆))[。.！!]?$/u;
function bareAssertion(text,candidate) {
  let s=text.trim().replace(/[。.！!]+$/u,'');
  if (/[，,；;！？?]/u.test(s)) return null;
  if(candidate.key && fold(s).startsWith(fold(candidate.key))) s=s.slice(candidate.key.length);
  return unquote(s.replace(/^(?:我的|你的)?(?:记录显示|应该是|是|在|放在|收在|叫)/u,''));
}
export function applyGroundedCandidate(answer,candidate) {
  if (typeof answer!=='string' || !candidate || candidate.certainty!=='direct') return answer;
  if (['boundary','permission_clarification','verbatim','document_field'].includes(candidate.kind)) return candidate.answer;
  if (absence.test(answer.trim())) return candidate.answer;
  if (candidate.kind==='behavior') return /^(?:好|好的|好呀|嗯|收到|明白|知道了)[。！!]?$/u.test(answer.trim())?candidate.answer:answer;
  const asserted=bareAssertion(answer,candidate);
  if(!asserted || fold(asserted)===fold(candidate.value)) return answer;
  if (candidate.relation==='personal_object') {
    const value=asserted.replace(new RegExp('^(?:我|你)'+adverbs+'(?:'+(candidate.predicate||actionPattern)+')(?:的)?(?:是)?','u'),'');
    return [...candidate.otherValues,...candidate.genericLabels].some(other=>fold(other)===fold(value)) ? candidate.answer : answer;
  }
  if(candidate.obsolete.some(x=>fold(x)===fold(asserted))) return candidate.answer;
  if (fold(asserted)==='不是'+fold(candidate.value) || fold(asserted)==='不在'+fold(candidate.value)) return candidate.answer;
  if (candidate.relation==='code' && /^[a-z\d][a-z\d-]{1,25}$/iu.test(asserted) &&
      /^[a-z\d][a-z\d-]{1,25}$/iu.test(candidate.value) && /\d/u.test(asserted) && /\d/u.test(candidate.value)) return candidate.answer;
  return answer;
}
export function recoverGroundedAnswer(answer,text,data) {
  return applyGroundedCandidate(answer,groundedAnswerCandidate(text,data));
}
