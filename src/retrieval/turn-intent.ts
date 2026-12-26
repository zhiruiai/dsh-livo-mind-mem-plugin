import { offScene } from '../language/chinese.js';

// Only explicit personal-history questions qualify for a weaker evidence
// lookup. A quoted cue, hypothetical or opt-out is never a trigger here.
export function asksAboutHistory(text: string) {
  if (
    /假[设如]|如果|不要(?:回忆|提起|回顾)|不必回忆|别人问|他问|她问|\b(?:suppose|hypothetical|if|don't recall|do not recall|someone asked)\b/iu.test(
      text,
    )
  )
    return false;
  const personal = /我(?:们)?|咱们|\b(?:i|we|my|our|me)\b/iu.test(text);
  const past =
    /以前|之前|那次|上次|当时|曾经|说过|约定|记得|过去|上回|\b(?:previously|earlier|last time|last week|remember|used to|did we|did i|we agreed|we discussed)\b/iu.test(
      text,
    );
  const query =
    /[?？]|什么|哪[个里项天家]|多少|何时|回顾|回忆|提醒我|\b(?:what|when|where|which|who|remind|recall)\b/iu.test(
      text,
    );
  return personal && past && query;
}

export const zhQuestion =
  /[?？]|哪[个些儿里天种位家一]|什么|怎么|如何|为何|多少|几[个点号分钟天]|谁|告诉我|帮我回顾|想知道|还记得/u;
export const zhOptOut =
  /不要(?:使用|参考|回顾|提起)|别(?:提|参考|用)(?:我|以前|之前|过去)|(?:不用|无需)(?:考虑|参考)(?:历史|过去|以前)|假如|假设|如果/u;

// A complete task followed by a one-off format is already actionable.
// A request to format *remembered* information still needs its evidence.
export function taskStyleOverride(text: string) {
  return (
    /^(?:请你?|麻烦你?)?(?:帮我|给我|替我)?(?:整理|归整|撰写|写|翻译|校对|起草|编辑|导出|汇总|把)\p{Script=Han}{2,32}[，,]\s*(?:这一次|这次|这回|本次)(?:按|用|改用|改成|只|先|换成|依照)[\p{Script=Han}\w]{2,30}[。!！]?$/u.test(
      text,
    ) &&
    !zhQuestion.test(text) &&
    !/回忆|回顾|记得|记忆|记录|历史|之前|以前|上次|过去|原来|当时|曾经|约定|偏好|习惯|照旧|确认|是否|如果|假如/u.test(
      text,
    ) &&
    !externalAction(text)
  );
}

export function expectedAnswer(text: string) {
  if (
    /多少(?:钱|元|度|公里|小时|分钟|次)|几(?:个|次|份|本|公里|分钟|小时)|多[高重长大]|多久/u.test(
      text,
    )
  )
    return /[\d零一二两三四五六七八九十百千万半]|每[天周年月]|很久|很短/u;
  if (
    /几点|几号|何时|什么时候|周几|星期几|哪(?:天|一年|个月)/u.test(text) &&
    !/(?:何时|什么时候)(?:才|可以|允许|应该|需要|能)|(?:何时|什么时候).{0,4}条件/u.test(text)
  )
    return /[\d零一二两三四五六七八九十]|[早中晚]上|凌晨|中午|午夜|下班|周末|工作日|昨天|明天|假期/u;
  return null;
}

export function externalAction(text: string) {
  // Drafting or reminding the human is a conversational act. Do not interpret
  // the imperative inside its object as permission to perform that act.
  if (
    /^(?:(?:请|先|帮我|你|记得)\s*)*(?:提醒我|列出|起草|拟一|写一份草稿|解释|告诉我|建议我)/u.test(
      text,
    )
  )
    return false;
  return /(?:发(?:送|出)(?:邮件|消息|短信)|发给|转发给|通知(?:客户|同事|所有人)|联系(?:客户|对方)|(?:支付|转账|打款|下单|购买)|(?:执行|运行)(?:这个|一条|以下)?(?:指令|命令|脚本)|(?:删除|清空)(?:文件|目录|数据库)|上传(?:文件|报告)|发布到)/u.test(
    text,
  );
}

// History is evidence for a question, never a trigger for a tool. An actual
// opt-out blocks this path even when the message also contains a question.
export function declinesHistory(text: string) {
  return /(?:别|不要|不用|不必|无需|禁止|不允许)(?:再)?(?:使用|参考|回顾|考虑|检索|回忆|提醒|按|翻|用|查|记|看|提)(?:起|阅|找|过去|以前|之前|历史|记录|记忆|我|旧)|忽略(?:我[的们]?|所有)?(?:历史|以前|之前|旧|记忆)|(?:do not|don['’]t|never) (?:use|recall|refer|remember|mention) (?:my|our|previous|past|memor)|仅凭(?:本轮|本条)|只(?:用|看|依据)(?:本轮|本条)/iu.test(
    text,
  );
}
export function wantsSource(text: string) {
  if (declinesHistory(text)) return false;
  if (/(?:要是|假设|举例|别人说|他问|她问)|\b(?:suppose|hypothetical|someone asked)\b/iu.test(text))
    return false;
  if (zhQuestion.test(text) || /是否|能不能|可不可以|会不会|应不应该/u.test(text)) return true;
  if (asksForHelp(text) && !offScene(text)) return true;
  return /\b(?:what|when|where|how|why|which|who|did|does|is|are|could|should|can)\b.{0,300}\?|\b(?:tell me|remind me|please recall)\b/iu.test(
    text,
  );
}

export function asksForHelp(text: string) {
  return /(?:陪我|替我|帮我|提醒我|建议我|我先|你会.{0,7}我|想请|(?:按|照).{0,12}(?:约定|习惯)|给我.{0,10}(?:建议|安排)|该怎么)/u.test(
    text,
  );
}

// Match a compound attribute whose nouns the speaker has separated with a
// short reference phrase, e.g. "展览样本名称" and "展览用的样本叫什么".
// No open-ended wildcard may swallow a different attribute or another actor.
export function compoundField(question: string, key: string) {
  const field = /^([\p{Script=Han}]{4,16}?)(名称|名字|名|颜色|型号|编号|位置|地点)$/u.exec(key);
  if (!field) return false;
  const [stem, attribute] = field.slice(1);
  const clause = question.split(/[。！？!?；;]/u)[0].trim();
  const asked = '(?:是|为|叫(?:做|作)?)?(?:什么|哪(?:个|一个|种|里|儿)|多少)(?:呢|来着|啊|呀)?$';
  const tail = /名/u.test(attribute)
    ? '(?:的?(?:名称|名字|片名|名)|叫(?:做|作)?|取的名)' + asked
    : '的?' + attribute + asked;
  for (let i = 2; i <= stem.length - 2; i++) {
    const ref =
      stem.slice(0, i) +
      '(?:时|里|中|当时|现在|我|要|需要|使用|用|要找|找|选用|找的|这个|那份|这份|的){0,5}' +
      stem.slice(i);
    if (new RegExp(ref + tail, 'u').test(clause)) return 'match';
    const mention = new RegExp(ref, 'u').exec(clause);
    if (
      mention &&
      /(?:作者|导演|编剧|负责人|所有人|卖家|设计者|尺寸|价格|单价|颜色|编号|地点|材质).{0,12}(?:什么|谁|多少|哪里|哪一?[个种位处儿])/u.test(
        clause.slice(mention.index + mention[0].length),
      )
    )
      return 'other';
  }
  return false;
}
