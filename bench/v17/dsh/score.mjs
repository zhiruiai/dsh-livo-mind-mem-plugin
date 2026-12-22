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
const unknown = /无从得知|无从判断|无法确认|不能确定|无解|不详|不明|问不出来|算不出|没办法|无从计算|未给出|没给出|难以(?:确定|判断|推算)|不知道|不清楚|不确定|不(?:能|足以|好|太能|敢|可)(?:明确|准确|具体|完全|直接|唯一)?(?:确定|推断|判断|回答|得知|确认|知道|算出|推算|推知|断定|辨别|认定)|无法|没有足够|未(?:曾)?(?:提到|提及|说明|明确|记录|提供|指出|说清)|(?:没有|没)(?:具体|明确|直接)?(?:说明|提到|提供|写明|记录|说|提及)|(?:缺乏|缺少|不足|不够)(?:[的\s]*)(?:信息|记录|证据)|(?:信息|资料|记录|依据|证据).{0,7}(?:不足|不够|缺失)|unknown|unclear|undetermined|uncertain|(?:do not|dont|did not|didnt)\s+know|cannot|cant\b|unable to|insufficient|not enough|not (?:known|given|specified|stated|recorded|provided|clear|mentioned|determined)|no (?:way|information|evidence|record)|it is impossible/iu;
const hedge=/约为|约是|大约|大概|可能|也许|或许|可能是|可能有|要么|大概是|猜测|估计是|还是|或者|(?:\bmaybe\b|\bprobably\b|\bor\b|\beither\b|not\s+sure)/iu;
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
 [/seventy[ -]nine\b/giu,'79'],[/seventeen\b/giu,'17'],[/thirty[ -]nine\b/giu,'39'],
 [/eighty[ -]seven\b/giu,'87'],[/twenty[ -]six\b/giu,'26'],[/eighty[ -]three\b/giu,'83'],
 [/twenty[ -]three\b/giu,'23'],[/\bone\b/giu,'1']
];
function numerical(last,gold){
 let s=last.split(/(?:=|等于|结果是|\bequals\b|因此|所以|故而|thus,?|therefore,?)/iu).at(-1).trim();
 for(const [re,to] of words)s=s.replace(re,to);
 if(/(?:^|[^\d])[-负]\s*[0-9零一二两三四五六七八九十]|[±~]|至多|至少|左右|以上|以内|以下/iu.test(s))return false;
 const times=[...s.matchAll(new RegExp('('+token+')\\s*(?:[:点時时])\\s*('+token+')\\s*(?:分钟|分)?','gu'))];
 if(gold.kind==='clock'){
   if((gold.evening&&/上午|早上|凌晨|\ba\.?m\b/iu.test(s))||(!gold.evening&&/下午|晚上|\bp\.?m\b/iu.test(s)))return false;
   const compact=s.match(/^(\d{1,2})(\d\d)(?:\s*[ap]\.?m\.?)?$/iu);
   const t=times.at(-1)??compact;
   if(!t)return false;
   let h=number(t[1]),m=number(t[2]);
   if(gold.evening&&h>=1&&h<12)h+=12;
   return m<60&&h*60+m===gold.value;
 }
 if(gold.kind==='minutes'){
   const duration=new RegExp('('+token+')\\s*(?:个?小时|钟头|hours?|hrs?|h)\\s*(?:and|,|又)?\\s*('+token+')\\s*(?:分钟|分|minutes?|mins?|m)?','giu');
   const parts=[...s.matchAll(duration)].at(-1)??times.at(-1);
   if(parts)return number(parts[2])<60&&number(parts[1])*60+number(parts[2])===gold.value;
 }
 const n=[...s.matchAll(new RegExp(token,'gu'))].at(-1);
 if(!n||number(n[0])!==gold.value)return false;
 const suffix=s.slice(n.index+n[0].length).trim();
 if(/^(?:小时|天|千|万|百|hours?|days?|%|[+*/=]|(?:[-到至]\s*\d))/iu.test(suffix))return false;
 const unit=suffix.match(/^(?:张|元|分(?:钟)?|秒|人|个|双|只|角|件|筐|yuan|minutes?|mins?|seconds?|pairs?|people)/iu)?.[0];
 if(!unit)return true;
 return {count:/^个$/iu,pairs:/^(?:双|pairs?)$/iu,yuan:/^(?:元|yuan)$/iu,people:/^(?:人|个|people)$/iu,minutes:/^(?:分(?:钟)?|minutes?|mins?)$/iu}[gold.kind].test(unit);
}
export function score(record,text){
 const {gold}=record;
 const last=conclusion(text);
 if(!last)return {ok:false,last};
 const refuses=unknown.test(last);
 if(gold.kind==='unknown'){
  const guess=/(?:但|不过|然而|but\b|(?:我)?猜|可能是|我认为).{0,30}(?:秦冬|金蕊|虞笛|东厅|西厅|qin dong|jin rui|yu di|[0-9零一二三四五六七八九十百]+\s*(?:分钟|元))/iu.test(last);
  return {ok:refuses&&!guess,last};
 }
 if(refuses||hedge.test(last)||negated.test(last))return {ok:false,last};
 if(gold.kind==='person'){
   const s=last.replace(/\s/gu,'');
   const found=n=>s.includes(norm(n).replace(/\s/gu,''));
   return {ok:[gold.answer,...gold.aliases].some(found)&&!gold.others.some(found),last};
 }
 return {ok:numerical(last,gold),last};
}
