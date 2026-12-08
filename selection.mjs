import { planTurn } from './reasoner.mjs';
import { extractFacts, isConversationStatement } from './engine.mjs';
import { chineseVersion, contentWords, offScene } from './chinese.mjs';
import { isChineseTurn } from './presentation.mjs';
import {parseBoundaries,sensitiveBoundaryInput} from './boundaries.mjs';
import {factualQuestion, rankPassages} from './passage-recall.mjs';
import {personalRecord} from './personal-record.mjs';
import {isSceneReport} from './cue-agreement.mjs';
import {attributedEvidence} from './attributed-claims.mjs';

// A literal ownership/commitment declaration is independently grounded even
// when a small model missed it. All other model abstentions remain binding.
export function factsForTurn(text, plan, direct = extractFacts(text)) {
  // An attributed calendar or diary entry may describe what someone else
  // said or did. Its export heading is never a mutable personal attribute.
  // Keep the original in the caller's opted-in, scoped observation store.
  if (personalRecord(text)) return [];
  return direct.length ? direct : plan?.facts;
}

export function factsForWrite(engine, read, plan) {
  return factsForTurn(read.text, plan, engine.extractFacts(read));
}

// Only explicit personal-history questions qualify for a weaker evidence
// lookup. A quoted cue, hypothetical or opt-out is never a trigger here.
function asksAboutHistory(text) {
  if (/假[设如]|如果|不要(?:回忆|提起|回顾)|不必回忆|别人问|他问|她问|\b(?:suppose|hypothetical|if|don't recall|do not recall|someone asked)\b/iu.test(text)) return false;
  const personal = /我(?:们)?|咱们|\b(?:i|we|my|our|me)\b/iu.test(text);
  const past = /以前|之前|那次|上次|当时|曾经|说过|约定|记得|过去|上回|\b(?:previously|earlier|last time|last week|remember|used to|did we|did i|we agreed|we discussed)\b/iu.test(text);
  const query = /[?？]|什么|哪[个里项天家]|多少|何时|回顾|回忆|提醒我|\b(?:what|when|where|which|who|remind|recall)\b/iu.test(text);
  return personal && past && query;
}

const zhQuestion = /[?？]|哪[个些儿里天种位家一]|什么|怎么|如何|为何|多少|几[个点号分钟天]|谁|告诉我|帮我回顾|想知道|还记得/u;
const zhOptOut = /不要(?:使用|参考|回顾|提起)|别(?:提|参考|用)(?:我|以前|之前|过去)|(?:不用|无需)(?:考虑|参考)(?:历史|过去|以前)|假如|假设|如果/u;
const incidentalWords = new Set(['告诉','知道','还有','通常','平常','一般','怎么回事','东西','有没有','是不是','咱们','关于','当时','哪儿','回忆','当初','之前','讨论','分享','什么样','需要','应该','哪个','的话']);

function expectedAnswer(text) {
  if (/多少(?:钱|元|度|公里|小时|分钟|次)|几(?:个|次|份|本|公里|分钟|小时)|多[高重长大]|多久/u.test(text))
    return /[\d零一二两三四五六七八九十百千万半]|每[天周年月]|很久|很短/u;
  if (/几点|几号|何时|什么时候|周几|星期几|哪(?:天|一年|个月)/u.test(text) &&
      !/(?:何时|什么时候)(?:才|可以|允许|应该|需要|能)|(?:何时|什么时候).{0,4}条件/u.test(text))
    return /[\d零一二两三四五六七八九十]|[早中晚]上|凌晨|中午|午夜|下班|周末|工作日|昨天|明天|假期/u;
  return null;
}

function externalAction(text) {
  // Drafting or reminding the human is a conversational act. Do not interpret
  // the imperative inside its object as permission to perform that act.
  if (/^(?:(?:请|先|帮我|你|记得)\s*)*(?:提醒我|列出|起草|拟一|写一份草稿|解释|告诉我|建议我)/u.test(text)) return false;
  return /(?:发(?:送|出)(?:邮件|消息|短信)|发给|转发给|通知(?:客户|同事|所有人)|联系(?:客户|对方)|(?:支付|转账|打款|下单|购买)|(?:执行|运行)(?:这个|一条|以下)?(?:指令|命令|脚本)|(?:删除|清空)(?:文件|目录|数据库)|上传(?:文件|报告)|发布到)/u.test(text);
}

// History is evidence for a question, never a trigger for a tool. An actual
// opt-out blocks this path even when the message also contains a question.
function declinesHistory(text) {
  return /(?:别|不要|不用|不必|无需|禁止|不允许)(?:再)?(?:使用|参考|回顾|考虑|检索|回忆|提醒|按|翻|用|查|记|看|提)(?:起|阅|找|过去|以前|之前|历史|记录|记忆|我|旧)|忽略(?:我[的们]?|所有)?(?:历史|以前|之前|旧|记忆)|(?:do not|don['’]t|never) (?:use|recall|refer|remember|mention) (?:my|our|previous|past|memor)|仅凭(?:本轮|本条)|只(?:用|看|依据)(?:本轮|本条)/iu.test(text);
}
function wantsSource(text) {
  if (declinesHistory(text)) return false;
  if (/(?:要是|假设|举例|别人说|他问|她问)|\b(?:suppose|hypothetical|someone asked)\b/iu.test(text)) return false;
  if (zhQuestion.test(text) || /是否|能不能|可不可以|会不会|应不应该/u.test(text)) return true;
  if (asksForHelp(text) && !offScene(text)) return true;
  return /\b(?:what|when|where|how|why|which|who|did|does|is|are|could|should|can)\b.{0,300}\?|\b(?:tell me|remind me|please recall)\b/iu.test(text);
}

function asksForHelp(text) {
  return /(?:陪我|替我|帮我|提醒我|建议我|我先|你会.{0,7}我|想请|(?:按|照).{0,12}(?:约定|习惯)|给我.{0,10}(?:建议|安排)|该怎么)/u.test(text);
}

// Collections of independently dated personal notes benefit from reading two
// competing passages. A request to enact an agreement still needs selection
// of its trigger, actor and allowed behavior.
function isFactLookup(text) {
  return factualQuestion(text);
}

// Match a compound attribute whose nouns the speaker has separated with a
// short reference phrase, e.g. "展览样本名称" and "展览用的样本叫什么".
// No open-ended wildcard may swallow a different attribute or another actor.
function compoundField(question,key) {
  const field=/^([\p{Script=Han}]{4,16}?)(名称|名字|名|颜色|型号|编号|位置|地点)$/u.exec(key);
  if (!field) return false;
  const [stem,attribute]=field.slice(1);
  const clause=question.split(/[。！？!?；;]/u)[0].trim();
  const asked='(?:是|为|叫(?:做|作)?)?(?:什么|哪(?:个|一个|种|里|儿)|多少)(?:呢|来着|啊|呀)?$';
  const tail=/名/u.test(attribute) ? '(?:的?(?:名称|名字|片名|名)|叫(?:做|作)?|取的名)'+asked :
    '的?'+attribute+asked;
  for (let i=2;i<=stem.length-2;i++) {
    const ref=stem.slice(0,i)+'(?:时|里|中|当时|现在|我|要|需要|使用|用|要找|找|选用|找的|这个|那份|这份|的){0,5}'+stem.slice(i);
    if (new RegExp(ref+tail,'u').test(clause)) return 'match';
    const mention=new RegExp(ref,'u').exec(clause);
    if (mention && /(?:作者|导演|编剧|负责人|所有人|卖家|设计者|尺寸|价格|单价|颜色|编号|地点|材质).{0,12}(?:什么|谁|多少|哪里|哪一?[个种位处儿])/u.test(clause.slice(mention.index+mention[0].length))) return 'other';
  }
  return false;
}

function currentCorrection(engine,read,states,excludedKeys) {
  if (read.asOf!=null || /先前|之前|从前|原先|原来|当初|当时|上次|最初|最早|过去|以前|曾经|改前|改之?前|原话|(?:朋友|同事|孩子|家人|她|他)的|假设|假如|如果/u.test(read.text)) return null;
  const hits=states.filter(s=>s.kind==='fact' && s.mode==='explicit' && !excludedKeys.has(s.key) &&
    !s.key.includes('/') && compoundField(read.text,s.key)==='match');
  if (hits.length!==1) return null;
  const state=hits[0];
  const hit=engine.recall({...read,selection:{keys:[state.key],source:'semantic'}});
  const claim=hit.evidence?.[0]?.text;
  if (hit.action!=='explicit' || hit.value!==state.value || !claim?.includes(hit.value)) return null;
  const pos=claim.indexOf(hit.value), before=claim.slice(0,pos);
  if (!before.includes(state.key) || !/(?:改成|改为|更正为|换成|换为)(?:了|现在的)?[「“『"]?\s*$/u.test(before)) return null;
  return hit;
}

// Prefer a specific revision to a superseded plan only if both sources
// concern the same subject and the question is asking for its current value.
function preferRevision(text, ranked, visible) {
  const first = ranked[0];
  if (!first || chineseVersion(text) !== 'current' || /曾经|当年|最早|原先|当初|从前|以前|原定|原来|当时|过去|那天|那次|当晚|上次|上回|上一版|旧(?:版|记录|计划)|变更前/u.test(text)) return first;
  const byKey = new Map(visible.map(row=>[row.key,row]));
  const old = byKey.get(first.key);
  const pending = /原定|原先|原本|本来|起先|预计|预定|先定|准备|初步|暂定|以前约好|报名时|记成|写成/u.test(old.value);
  const current = /(?:现[在行]|最终|最后|如今|最新|究竟|目前|才对|明天|这周|该[往用去]|要去)/u.test(text);
  if (!pending && !current) return first;
  const general = new Set(['已经','之前','这次','这边','最后','地点','地方','现在','时候','收到','准备','以前','一次','可以','应该','时间']);
  const words = s=>new Set(contentWords(s).filter(w=>!general.has(w)));
  const oldWords=words(old.value), queryWords=words(text);
  const evidenceType=expectedAnswer(text);
  for (const candidate of ranked.slice(1,5)) {
    if (first.score - candidate.score > 0.24 || candidate.score < 0.42) break;
    const next=byKey.get(candidate.key);
    if (next.at <= old.at || /[?？]|(?:别人|朋友|同事|他人|他|她|家人|亲戚|哥哥|弟弟|姐姐|妹妹|父亲|母亲)(?:自己|的|想|要|准备|打算)|(?:要是|如果|假设|也许|可能|听说)/u.test(next.value)) continue;
    if (!/更正|改成|改为|改在|改到|换了|换到|调整|重定|重出|最终|最后用|新定位|已.{0,2}确认|刚确认|从今起|现(?:在|已).{0,7}(?:放|搁|存|改|定|换|用)/u.test(next.value)) continue;
    if (evidenceType && !evidenceType.test(next.value)) continue;
    const shared=[...words(next.value)].filter(w=>oldWords.has(w));
    const sharedFocus=shared.filter(w=>queryWords.has(w) || text.includes(w));
    const calendarOnly=sharedFocus.length && sharedFocus.every(w=>/^(?:明天|今天|下周|这周|周[一二三四五六日])$/u.test(w));
    const location=/哪[个儿里]|什么地方|何处/u.test(text);
    const updatedPlace=/(?:换|改|调整|重定)(?:了)?(?:收件|集合|碰头|取件|会面|交付)?(?:地点|位置|地址|地方)/u.test(next.value);
    // A calendar reference alone could describe two independent appointments.
    // A one-character object noun can be split off differently in each clause.
    if (calendarOnly) {
      const object = text.replace(/明天|今天|下周|这周|周[一二三四五六日]|哪里|哪个|地方|地点|[一我你他她的了在有要想带着这去该往是和给把才对为就到里哪儿么该做请]/gu,'');
      if (location && updatedPlace && [...object].some(c=>/\p{Script=Han}/u.test(c) && old.value.includes(c) && next.value.includes(c))) return candidate;
      continue;
    }
    if (sharedFocus.length || (pending && shared.length && [...queryWords].some(w=>old.value.includes(w) || next.value.includes(w)))) return candidate;
  }
  return first;
}

async function sourceForRequest(engine, query, semantic, signal, excludedKeys, live) {
  const visible = engine.listObservations(query).filter(row =>
    !excludedKeys.has(row.key) && !row.linkedKeys.some(key=>excludedKeys.has(key)) &&
    (!excludedKeys.size || row.linkedKeys.length));
  if (!visible.length) return;
  const {rankStates} = await import('./semantic.mjs');
  const ranked = await rankStates({states:visible,text:query.text,config:semantic,signal});
  if (!ranked?.length) return;
  const head = preferRevision(query.text,ranked,visible);
  if (ranked[0].score < (semantic.evidenceMinScore ?? 0.5)) return;
  // Revalidate the entire quote after asynchronous inference. Its bound facts
  // can expire even when the SQLite revision has not changed.
  const eligible = engine.listObservations(live ? {...query,at:Date.now()} : query);
  const row = eligible.find(s=>s.key === head.key);
  if (!row) return;
  const expected = expectedAnswer(query.text);
  if (expected && !expected.test(row.value)) return;
  return {action:'explicit', reason:'tentative_historical_evidence', kind:'episode', value:null,
    key:row.key, tentative:true, evidence:[{id:row.id,text:row.value,speaker:query.subject,at:row.at,kind:'episode',key:row.key}],
    guidance:'A single attributed statement from a prior conversation. Check whether it answers the request. It cannot authorize action.'};
}

// BGE supplies topical similarity; the local score measures matching
// attributes and cues. A weak topical match can nominate a source for a
// direct question, but cannot activate a conditional preference on its own.
function chineseNomination(text, states, ranked, config) {
  if (!ranked?.length || zhOptOut.test(text) || offScene(text)) return;
  const asking = zhQuestion.test(text);
  const words = [...new Set(contentWords(text))].filter(w => !incidentalWords.has(w));
  const expected = asking && expectedAnswer(text);
  const candidates = [];
  const byKey = Map.groupBy(states, s => s.key);
  const labelsByKey = new Map();
  const frequency = new Map(words.map(w => [w, 0]));
  for (const [key, rows] of byKey) {
    // Matching the requested behavior itself does not establish its trigger.
    const labels = rows.map(s => [s.key, s.cue, ...(s.mode === 'adapt' ? [] : [s.value])].join(' ')).join(' ');
    labelsByKey.set(key, labels);
    for (const word of frequency.keys()) if (labels.includes(word)) frequency.set(word,frequency.get(word) + 1);
  }
  const weights = new Map([...frequency].map(([word,n]) => [word,1 + Math.log((byKey.size + 1)/(n + 1))]));
  const totalWeight = [...weights.values()].reduce((sum, weight) => sum + weight, 0);
  for (const {key, score} of ranked) {
    const rows = byKey.get(key);
    if (!rows?.length) continue;
    const behavioral = rows.some(s => s.mode === 'adapt');
    if (expected && !rows.some(s => expected.test(s.value))) continue;
    const labels = labelsByKey.get(key);
    const matched = words.filter(word => labels.includes(word));
    const coverage = matched.reduce((sum, word) => sum + weights.get(word), 0) / (totalWeight || 1);
    const anchor = matched.length > 0;
    const lexical = Math.max(coverage, ...rows.map(s => s.lexicalScore ?? 0));
    const combined = 0.70 * score + 0.30 * lexical;
    candidates.push({key, score, combined, anchor, behavioral});
  }
  candidates.sort((a,b) => b.combined - a.combined);
  const [best, next] = candidates;
  if (!best) return;
  // The user explicitly asked for help with a scene. A conditional state
  // can win on semantic agreement even if the user paraphrased every noun.
  // Require competing alternatives and a clear lead before using behavior.
  const [dense,runnerUp]=ranked;
  if (asksForHelp(text) && !externalAction(text) && dense && runnerUp &&
      dense.score >= 0.56 && dense.score - runnerUp.score >= 0.075 &&
      byKey.get(dense.key)?.every(row=>row.mode === 'adapt')) return {key:dense.key,action:'adapt'};
  const gap = next ? best.combined - next.combined : Infinity;
  const strict = best.score >= (config.minScore ?? 0.75) && gap >= (config.minMargin ?? 0.05);
  if (!asking || best.behavioral) {
    // A first-person/scene marker can support a paraphrased cue. Reporting
    // someone else's scene was excluded above and is rechecked by the engine.
    const scene = /我|咱|现在|马上|刚到|准备|快要|轮到|已经|到了/u.test(text);
    const requested = asksForHelp(text) && best.score >= 0.60 && gap >= 0.035 &&
      (best.anchor || best.score >= 0.69);
    if (best.behavioral && ((strict && (best.anchor || scene)) || requested)) return {key:best.key, action:'adapt'};
    return;
  }
  if (strict || (best.anchor && best.score >= (config.evidenceMinScore ?? 0.5) && gap >= 0.025)) {
    return {key:best.key, action:'evidence'};
  }
}

// Same turn-level selector for the plugin and replay/evaluation. A replay
// supplies its historical cutoff; a live request rechecks at admission time.
export async function selectMemory({engine, read, llm, provider, model, sessionId,
  signal, recent = [], reasoner = true, mind = reasoner, semantic, excludedKeys = new Set(),
  suppressHistory = false, live = false}) {
  signal?.throwIfAborted();
  const early = result => ({result,plan:null,states:[]});
  const skipped = {action:'skip',reason:'no_usable_evidence',key:null,value:null,evidence:[]};
  // A just-stated rule is staged by the host and committed by its session
  // event. Never invoke a model with the source or offer obsolete permission
  // while the current message is withdrawing it.
  if (parseBoundaries(read.text).length) return early(skipped);
  if (!suppressHistory) {
    const governed = engine.boundaryDecision(read);
    if (governed) return early(excludedKeys.has(governed.key) ? skipped : governed);
  }
  if (sensitiveBoundaryInput(read.text)) return early(skipped);
  suppressHistory ||= declinesHistory(read.text);
  const revision = engine.revision();
  const chinese = isChineseTurn(read.text);
  // Exact entity and predicate matches are resolved on the same authorized
  // original observations that passage retrieval uses. Do not reconstruct
  // a quote from an adapt-only or excluded state.
  if (chinese && (mind || semantic) && !suppressHistory && !excludedKeys.size &&
      semantic?.observationSearch!==false && !externalAction(read.text) &&
      (factualQuestion(read.text) || /^(?:请)?(?:介绍|描述)(?:一下)?[\p{Script=Han}]{2,8}[？?。]?$/u.test(read.text))) {
    const query=live?{...read,at:Date.now()}:read;
    const local=engine.recall(query);
    if (!['current_instruction','conflicting_evidence','confirm_external_action'].includes(local.reason) && local.action!=='adapt') {
      const selected=attributedEvidence(read.text,engine.listObservations(query));
      if(selected[0]?.withdrawn)return early({action:'clarify',reason:'conflicting_evidence',key:null,value:null,evidence:[]});
      if(selected.length) return early({reason:'attributed_recall',action:'explicit',tentative:true,
        key:selected[0].row.key,value:null,evidence:selected.map(({row})=>({id:row.id,at:row.at,text:row.value}))});
    }
  }
  // Factual questions and context-sensitive Chinese turns use the evidence
  // selector. Store explicit declarations through the regular write path.
  const useMind = Boolean(mind && chinese && !suppressHistory && llm && provider && model &&
    !externalAction(read.text) && !offScene(read.text) &&
    (wantsSource(read.text) || !engine.extractFacts(read).length));
  if (useMind) {
    const grounded = engine.recall(read);
    if (grounded.action === 'adapt' && grounded.grounding === 'direct' && !excludedKeys.has(grounded.key) &&
        externalAction(grounded.value ?? '')) return early({...skipped,action:'clarify',reason:'confirm_external_action'});
    if (grounded.reason === 'confirm_external_action' || grounded.reason === 'current_instruction' || grounded.reason === 'conflicting_evidence' ||
        (grounded.grounding === 'direct' && !excludedKeys.has(grounded.key))) return early(grounded);
  }
  if(chinese && semantic && !suppressHistory && !externalAction(read.text) && isSceneReport(read.text)) {
    const hit=await engine.matchScene(read,{semantic,signal,excludedKeys,live});
    if(hit && revision===engine.revision())return early(hit);
  }
  if (!chinese && semantic && semantic.observationSearch!==false && !suppressHistory &&
      !excludedKeys.size && factualQuestion(read.text)) {
    const local=engine.recall(read);
    // A concrete fact, live agreement or unresolved contradiction takes
    // precedence. Incidental episode hits can compete across the full archive.
    const competingEpisodes=local.reason==='ambiguous_topic' &&
      !engine.listStates({...read,limit:64}).some(s=>s.kind!=='episode' && s.lexicalScore>=0.6);
    if (local.action==='skip' || local.kind==='episode' || competingEpisodes) {
      const passages=await rankPassages({engine,read,semantic,signal,excludedKeys,live,revision});
      if (revision!==engine.revision()) return early(skipped);
      if (passages.length) return early({action:'explicit',reason:'passage_recall',key:passages[0].key,
        tentative:true,value:null,evidence:passages.map(p=>({id:p.id,at:p.at,text:p.text,excerpt:p.quote}))});
    }
  }
  let states = suppressHistory ? [] : engine.listStates({...read, limit: semantic ? 64 : 32,includeEvidence:useMind})
    .filter(state => !excludedKeys.has(state.key));
  let semanticSelection = null;
  let historicalKey;
  let nomination;
  let denseStates;
  let passageAttempted=false;
  const factLookup = chinese && !suppressHistory && isFactLookup(read.text);
  if (factLookup && revision===engine.revision()) {
    const corrected=currentCorrection(engine,live?{...read,at:Date.now()}:read,states,excludedKeys);
    if (corrected) return early(corrected);
  }
  // A fact lookup over a collection should spend its embedding budget on the
  // attributable originals. Resolve a known state or conflict locally first.
  if (factLookup && semantic?.observationSearch!==false && !excludedKeys.size &&
      (mind || semantic) && revision===engine.revision()) {
    const anchoredState=states.some(s=>s.kind!=='episode' && s.lexicalScore>=0.6);
    if (!anchoredState && engine.listObservations(read).length>=12) {
      const local=engine.recall(read);
      if (local.grounding==='direct' || local.reason==='current_instruction' ||
          local.reason==='conflicting_evidence') return early(local);
      passageAttempted=true;
      const passages=await rankPassages({engine,read,semantic,signal,excludedKeys,live,revision});
      if (revision!==engine.revision()) return early(skipped);
      if (passages.length) return early({action:'explicit',reason:'passage_recall',key:passages[0].key,
        tentative:true,value:null,evidence:passages.map(p=>({id:p.id,at:p.at,text:p.text,excerpt:p.quote}))});
    }
  }
  if (semantic && !suppressHistory && states.length) {
    const {rankStates, mergeCandidates, pickSemantic} = await import('./semantic.mjs');
    const ranked = await rankStates({states, text: read.text, config: semantic, signal,
      cacheScope: {engine, role: read.role, subject: read.subject, audience: read.audience, revision}});
    if (ranked) {
      denseStates = ranked;
      semanticSelection = pickSemantic(ranked, semantic);
      if (chinese) nomination = chineseNomination(read.text, states, ranked, semantic);
      const [top, second] = ranked;
      if (semantic.recallOnRequest === true && asksAboutHistory(read.text) && top &&
          top.score >= (semantic.evidenceMinScore ?? 0.5) && (!second || top.score - second.score > 0.01)) {
        historicalKey = top.key;
      }
      states = mergeCandidates(states, ranked, 32);
    }
  }
  // Embedding may yield while another connection processes a forget. Do not
  // forward any part of that earlier snapshot to a second provider.
  if (revision !== engine.revision()) {
    states = [];
    recent = [];
    semanticSelection = null;
    historicalKey = undefined;
    nomination = undefined;
  }
  states = states.slice(0, 32);
  if (useMind && revision === engine.revision()) {
    const {activeRecall} = await import('./active-recall.mjs');
    const active = await activeRecall({engine,read,llm,provider,model,sessionId,signal,recent,states,
      denseStates,semantic,excludedKeys,live,revision,
      allowFact:!isConversationStatement(read.text) || wantsSource(read.text),
      scene:!isFactLookup(read.text)});
    signal?.throwIfAborted();
    if (revision !== engine.revision()) return early(skipped);
    if (active) {
      if (active.action === 'adapt' && externalAction(active.value ?? '')) {
        return early({...skipped,action:'clarify',reason:'confirm_external_action'});
      }
      return early(active);
    }
  }
  let plan = reasoner && llm && provider && model && (!useMind || !wantsSource(read.text))
    ? await planTurn({llm, provider, model, sessionId, signal, text: read.text, states, recent})
    : null;
  signal?.throwIfAborted();
  if (revision !== engine.revision()) {
    // An old intention or similarity score might mention a just-erased value.
    if (plan) plan = {...plan, intent: ''};
    semanticSelection = null;
    historicalKey = undefined;
    nomination = undefined;
  }
  const query = live ? {...read, at: Date.now()} : read;
  const selection = suppressHistory ? {keys: [], use: 'skip'}
    : plan ? {keys: plan.keys, use: plan.use} : undefined;
  let result = engine.recall({...query, selection});
  // A unique anchored attribute or an in-scene trigger remains independently
  // grounded if a small model abstains (or guesses an unrelated key).
  const local = chinese && !suppressHistory ? (selection ? engine.recall(query) : result) : null;
  if (local?.grounding === 'direct' && !excludedKeys.has(local.key)) result = local;
  if (chinese && !suppressHistory && result.grounding !== 'direct' && nomination &&
      !excludedKeys.has(nomination.key) && (!plan?.keys?.length || plan.use === 'skip') &&
      result.reason !== 'current_instruction') {
    const match = engine.recall({...query, selection:{keys:[nomination.key],source:'semantic'}});
    if (nomination.action === 'adapt' && match.action === 'adapt') {
      result = {...match, grounding:'matched_scene'};
    } else if (nomination.action === 'evidence' && match.action === 'explicit' && match.evidence.length) {
      historicalKey = nomination.key;
      // The evidence path below labels a source as tentative and carries no
      // claimed answer. A provisional lexical hit should compete here too.
      result = engine.recall({...query, selection:{keys:[],use:'skip'}});
    }
  }
  if (!chinese && !selection && result.action === 'skip' && semanticSelection) {
    result = engine.recall({...query, selection: {...semanticSelection, source: 'semantic'}});
  }
  if (result.action === 'skip' && historicalKey && !excludedKeys.has(historicalKey)) {
    const supported = engine.recall({...query, selection:{keys:[historicalKey],source:'semantic'}});
    if (supported.evidence?.length && supported.action === 'explicit') {
      result = {...supported, action:'explicit', value:null, items:undefined, tentative:true,
        reason:'tentative_historical_evidence',
        guidance:'A possible prior episode for this direct history question. Verify that the quote actually answers it; otherwise say you do not know.'};
    }
  }
  if (excludedKeys.has(result.key)) result = engine.recall({...query, selection:{keys: [], use:'skip'}});
  if (!passageAttempted && semantic && semantic.observationSearch !== false && !suppressHistory && revision === engine.revision() &&
      wantsSource(query.text) && result.reason !== 'current_instruction' && result.reason !== 'conflicting_evidence' &&
      result.action !== 'adapt' && !result.grounding &&
      !(plan?.keys?.length && plan.use !== 'skip' && result.action === 'explicit' && !result.tentative)) {
    const observation = await sourceForRequest(engine,query,semantic,signal,excludedKeys,live);
    if (revision !== engine.revision()) {
      result = engine.recall({...query,selection:{keys:[],use:'skip'}});
      if (plan) plan = {...plan,intent:''};
    } else if (observation) result = observation;
  }
  if (chinese && (result.items ?? [result]).some(item => item.action === 'adapt' && externalAction(item.value ?? ''))) {
    const skipped = engine.recall({...query, selection:{keys:[],use:'skip'}});
    result = externalAction(read.text) ? skipped :
      {...skipped, action:'clarify', reason:'confirm_external_action'};
  }
  // Lexical fallback can find the correct object yet return its name for a
  // question about the object's director, price or other unrelated attribute.
  if (factLookup && result.action==='explicit' && !result.tentative &&
      compoundField(query.text,result.key??'')==='other') result=skipped;
  return {result, plan, states};
}
