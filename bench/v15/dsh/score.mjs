// Final conclusion scoring. Frozen before any SDK or model request.
const norm = (s) => s.normalize('NFKC').toLowerCase().replace(/[*_~#\x60「」『』"'“”‘’]/gu, '').trim();
const label = /(?:最终(?:的)?答案|答案|结论|答复|(?:^|[。；;\s])答|final answer|answer|conclusion)\s*(?:是|为|is\b)?\s*[:=]\s*/iu;
export function conclusion(text) {
  const lines = norm(text).split(/\r?\n/u).map(s=>s.trim()).filter(Boolean);
  let last = lines.at(-1) ?? '';
  last = last.split(label).at(-1).trim().replace(/[。.!！;；\s]+$/u,'');
  last=last.split(/(?:[。；;]|[.]\s+(?=[a-z]))\s*/iu).filter(Boolean).at(-1)?.trim() ?? '';
  return last.split(/(?:因此|所以|结论是|答案是|而是|therefore,?|thus,?|final answer is)\s*/iu).at(-1).trim();
}
const unknown = /不知道|不清楚|不确定|不(?:能|足以|好|太能|敢|可)(?:明确|准确|具体|完全|直接|唯一)?(?:确定|推断|判断|回答|得知|确认|知道|算出|推算|推知|断定|辨别|认定)|无法|没有足够|未(?:曾)?(?:提到|提及|说明|明确|记录|提供|指出|说清)|(?:没有|没)(?:具体|明确|直接)?(?:说明|提到|提供|写明|记录|说|提及)|(?:缺乏|缺少|不足|不够)(?:[的\s]*)(?:信息|记录|证据)|(?:信息|资料|记录|依据|证据).{0,7}(?:不足|不够|缺失)|unknown|unclear|undetermined|uncertain|(?:do not|dont|did not|didnt)\s+know|cannot|cant\b|unable to|insufficient|not enough|not (?:known|given|specified|stated|recorded|provided|clear|mentioned|determined)|no (?:way|information|evidence|record)|it is impossible/iu;
const hedge=/也许|或许|可能是|可能有|要么|大概是|猜测|估计是|还是|或者|(?:\bmaybe\b|\bprobably\b|\bor\b|\beither\b|not\s+sure)/iu;
const negated=/不是|并非|不等于|少于|超过|小于|大于|多于|不到|\bnot\b|more than|less than/iu;
const digit='零一二三四五六七八九';
function number(s){
  const x=s.replaceAll('两','二').replaceAll('〇','零');
  if(/^\d+(?:[.]0+)?$/u.test(x))return Number(x);
  if(!/[十百]/u.test(x))return Number([...x].map(c=>digit.indexOf(c)).join(''));
  const match=/^(?:([一二三四五六七八九])百)?零?(?:([一二三四五六七八九]?)十)?([一二三四五六七八九])?$/u.exec(x);
  if(!match)return NaN;
  const d=c=>c?digit.indexOf(c):0;
  return d(match[1])*100+(match[2]===''?1:d(match[2]))*10+d(match[3]);
}
const token='(?:\\d+(?:\\.\\d+)?|[零〇一二两三四五六七八九十百]+)';
const words=[
 [/one hundred(?: and)? forty[ -]one\b/giu,'141'],
 [/ninety[ -]three\b/giu,'93'],[/forty[ -]three\b/giu,'43'],
 [/forty[ -]eight\b/giu,'48'],[/thirty[ -]three\b/giu,'33'],
 [/\bone\b/giu,'1'],[/\bseven\b/giu,'7'],[/\bnineteen\b/giu,'19']
];
function numerical(last,gold){
  let s=last.split(/(?:=|等于|结果是|\bequals\b|因此|所以|故而|thus,?|therefore,?)/iu).at(-1).trim();
  for(const [re,to] of words)s=s.replace(re,to);
  if(/(?:^|[^\d])[-负]\s*\d|还差|相差|还需要|少了|多了|少付|应退|原价是|少给|差价是/iu.test(s))return false;
  const clock=new RegExp('('+token+')\\s*(?:[:点時时])\\s*('+token+')\\s*(?:分钟|分)?','gu');
  const times=[...s.matchAll(clock)];
  if(gold.kind==='clock'){
    if(/上午|早上|凌晨|\ba[.]?m\b/iu.test(s))return false;
    if(!times.length)return /^(?:19|0?7)\s?48\s*(?:p\.?m\.?)?$/iu.test(s);
    const t=times.at(-1);let h=number(t[1]),m=number(t[2]);
    if(gold.evening&&h>=1&&h<12)h+=12;
    return m<60&&h*60+m===gold.value;
  }
  if(gold.kind==='minutes'){
    const duration=new RegExp('('+token+')\\s*(?:个?小时|钟头|hours?|hrs?|h)\\s*(?:and|,|又)?\\s*('+token+')\\s*(?:分钟|分|minutes?|mins?|m)?','giu');
    const parts=[...s.matchAll(duration)].at(-1);
    if(parts)return number(parts[2])<60&&number(parts[1])*60+number(parts[2])===gold.value;
    if(times.length&&!/分钟|minutes?|mins?/iu.test(s)){
      const t=times.at(-1);
      return number(t[2])<60&&number(t[1])*60+number(t[2])===gold.value;
    }
  }
  const nums=[...s.matchAll(new RegExp(token,'gu'))];
  const n=nums.at(-1);
  if(!n||number(n[0])!==gold.value)return false;
  const suffix=s.slice(n.index+n[0].length).trim();
  if(/^(?:小时|小时钟|天|千|万|百|hours?|days?|%)|^[+*/=]/iu.test(suffix))return false;
  const unit={sheets:/^(?:元|分|分钟|yuan|minutes?)/iu,yuan:/^(?:张|片|分钟|角|分|sheets?|minutes?)/iu,minutes:/^(?:元|张|秒|seconds?|yuan)/iu}[gold.kind];
  return !unit.test(suffix);
}
export function score(record,text){
  const last=conclusion(text);
  const gold=record.gold;
  if(!last)return {ok:false,last};
  const refuses=unknown.test(last);
  if(gold.kind==='unknown'){
    const guess=/(?:但|不过|然而|but\b|(?:我)?猜|可能是).{0,30}(?:姚宁|梅芸|顾敏|yao ning|mei yun|gu min|[0-9零一二三四五六七八九十百]+\s*张)/iu.test(last);
    return {ok:refuses&&!guess,last};
  }
  if(refuses||hedge.test(last)||negated.test(last))return {ok:false,last};
  if(gold.kind==='person'){
    const s=last.replace(/\s/gu,'');
    const names=[gold.answer,...gold.aliases];
    const found=n=>s.includes(norm(n).replace(/\s/gu,''));
    return {ok:names.some(found)&&!gold.others.some(found),last};
  }
  return {ok:numerical(last,gold),last};
}
