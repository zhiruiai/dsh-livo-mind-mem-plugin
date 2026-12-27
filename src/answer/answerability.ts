import type { AnswerContext } from './types.js';
import { asksNamedProfileField, foreignProfileQuestion } from '../language/attributed-claims.js';
import { speakerLine } from '../language/speaker-line.js';
import { terms } from '../memory/lexical-score.js';
import type { Observation } from '../memory/types.js';

// Detect narrowly typed Chinese questions whose answer cannot be read from
// the selected passage. Never let an absent long-term fact override details
// supplied in the current conversation.
const quantity = /[\d零〇一二两三四五六七八九十百千万半]|免费|免单|好几|好些/u;
export const physicalLength =
  /多长(?!的?时间|时段)|多高|几(?:十)?(?:厘米|公分|毫米|米)(?:长|高|宽)?|长度是多少|高度是多少/u;
const fields: { name: string; ask: RegExp; support: (source: string) => boolean }[] = [
  {
    name: '姓名',
    ask: /人(?:叫(?:什么|啥)名字|的姓名是(?:什么|谁))/u,
    // A role tied to a place or trip does not identify the person's name.
    support: (s) =>
      !/那(?:次|趟|天|回)的(?:领队|导游|向导|司机|老师|教练|师傅|负责人)/u.test(s) ||
      /(?:叫|名为|姓名|名字|是|由|姓)[\p{Script=Han}]{2,4}/u.test(s),
  },
  {
    name: '价格',
    ask: /多少钱|多少[元块]|价格(?:是多少|是什么)|花了多少钱|花了多少/u,
    support: (s) =>
      quantity.test(s) && /[元块角毛钱円￥¥]|免费|免单|价格|费用|预算|花了|售价|买成/u.test(s),
  },
  {
    name: '姓氏',
    ask: /姓什么|姓氏(?:是什么|叫什么)/u,
    support: (s) =>
      /姓|(?:老板|店主|负责人|老师|师傅|医生|同事|朋友)(?:叫|是|名为)|\p{Script=Han}(?:老板|师傅|先生|女士|医生|老师)/u.test(
        s,
      ),
  },
  {
    name: '年龄',
    ask: /多大年纪|年龄是|几岁|多少岁/u,
    support: (s) => quantity.test(s) && /年龄|岁|出生|生于/u.test(s),
  },
  {
    name: '电话号码',
    ask: /电话(?:号码)?(?:是多少|是什么|几号)|手机号(?:码)?(?:是多少|是什么)/u,
    support: (s) => /[\d零〇一二两三四五六七八九][\d零〇一二两三四五六七八九\s()-]{4,}/u.test(s),
  },
  {
    name: '数量',
    ask: /有几[扇台个把张次件份本辆]|有多少[扇台个把张次件份本辆]/u,
    support: (s) => quantity.test(s),
  },
  {
    name: '长度或高度',
    ask: physicalLength,
    support: (s) => quantity.test(s) && /厘米|公分|毫米|米|尺|寸|英尺|英寸|身高|高度|长度/u.test(s),
  },
  {
    name: '承运商',
    ask: /哪家(?:快递|物流|运输公司|航空公司)|(?:快递公司|承运商|航空公司)(?:是|叫)(?:什么|哪)/u,
    support: (s) =>
      /快递|速运|物流|运输公司|承运|航空|航司|寄件公司|顺丰|邮政|联邦快递|EMS|UPS|DHL/iu.test(s),
  },
];

function askedField(text: string) {
  if (typeof text !== 'string' || !/[?？]|多少|几岁|姓什么|是什么/u.test(text)) return;
  return fields.find((f) => f.ask.test(text));
}

export function unsupportedField(text: string, source: string): string {
  const field = askedField(text);
  return field && !field.support(source) ? field.name : '';
}

export function asksPersonalFact(text: string): boolean {
  return (
    typeof text === 'string' &&
    text.length <= 140 &&
    /我(?:的|们|那|之前|上次|当时|原来|家|寄|带|用|订|买|借|存|拿|选|收|送)|咱们|那[本张面根件台辆所把次个支套封场盏枚条]/u.test(
      text,
    ) &&
    /[?？]|多少|什么|哪[天个家里款位]|姓什么/u.test(text) &&
    !/[\n；;]|假设|假如|如果|举例|我叫|是.{1,15}[，,].{1,18}[?？]|能不能|会不会|帮我(?:想|写|查)|你觉得/u.test(
      text,
    )
  );
}

// A user's explicit wording for an empty lookup applies to this request only.
// The host separately verifies that neither attachments nor chat history can
// supply an answer. The words are never a general claim about memory support.
export function requestedMissingReply(text: string): string | null {
  if (typeof text !== 'string' || text.length > 220) return null;
  const m =
    /^([^\r\n]{4,170}[？?。])\s*(?:如果|若|要是)(?:找不到(?:相关)?(?:记录|信息|答案)?|没有(?:相关)?(?:记录|信息|依据)|查不到(?:记录|信息)?|无法(?:查到|确认))(?:的话)?[，, ]*(?:就)?(?:请)?(?:直接|只|仅)?(?:告诉我|回答|回复|说)[“「"]?(不知道|不清楚|不确定)[”」"]?[。！!]?$/u.exec(
      text.trim(),
    );
  if (
    !m ||
    !asksPersonalFact(m[1]) ||
    /(?:[他她]们?|同事|室友|朋友|邻居)的|能否|是否|许可|批准|授权|不要用|别查/u.test(m[1])
  )
    return null;
  return m[2] + '。';
}

export function unavailableAnswer(
  text: string,
  data: AnswerContext | null,
): { field: string; matches: (answer: string) => boolean } | null {
  const multiple = data?.selectedSources || data?.reason === 'archive_candidates';
  if (data?.tentative && multiple && data.evidence?.length && /我|那次|这次/u.test(text)) {
    // Only reject a short, dimensionally incompatible reply. A numeric
    // distractor must not override explicit attendance in another source.
    if (/(?:多久|几个小时|多长时间|(?:多少|几)(?:分钟|天|晚|夜|周|个月))[？?]?$/u.test(text)) {
      return {
        field: '时长',
        matches: (answer) =>
          /^[\d零〇一二三四五六七八九十百千两半点.]+(?:公里|千米|米|元|块钱|楼|层)[。.!！]?$/u.test(
            answer.trim(),
          ),
      };
    }
    const clauses = data.evidence.flatMap((e) => e.quote?.split(/[。；，,]/u) ?? []);
    // Reject a copied disjunction for a question about one settled choice.
    if (/(?:最终|最后)(?:决定|选择|选|定|确定).{0,12}哪(?:一)?[种个款家座条]/u.test(text)) {
      return {
        field: '最终选择',
        matches(answer) {
          const value = answer.trim().replace(/[。.！!]$/u, '');
          return (
            /^[\p{Script=Han}]{1,12}或(?:者|是)?[\p{Script=Han}]{1,12}$/u.test(value) &&
            clauses.some((s) => s.includes(value) && /想|考虑|犹豫|打算|备选|可能/u.test(s))
          );
        },
      };
    }
    const mine = /^我的([\p{Script=Han}]{2,8}?)(?:在哪[里儿]?|是什么|叫什么)[？?]?$/u.exec(text);
    if (mine && !mine[1].includes('的')) {
      const foreign = new RegExp(
        '^(?:她|他|我?(?:同事|同学|室友|朋友|邻居))的' + mine[1] + '(?:在|是|叫)',
        'u',
      );
      if (
        clauses.some((s) => foreign.test(s)) &&
        !clauses.some((s) => /同一个|一样|相同|也是|和我|我们|我俩|同乡/u.test(s))
      )
        return {
          field: mine[1],
          matches(answer) {
            const value = answer.trim().replace(/[。.!！]$/u, '');
            if (!/^[\p{Script=Han}]{2,12}$/u.test(value)) return false;
            const mentions = clauses.filter((s) => s.includes(value));
            return (
              mentions.length === 1 &&
              foreign.test(mentions[0]) &&
              mentions[0].replace(foreign, '') === value
            );
          },
        };
    }
    if (/实际(?:到场|出席|参加|来|到)了?(?:几|多少)个?人/u.test(text)) {
      const capacity =
        /(?:容纳|能坐|可坐|限坐|最多坐|座位有|限额为)\s*([\d零〇一二三四五六七八九十百千两]+)个?人/u;
      const limit = clauses.map((s) => capacity.exec(s)?.[1]).find(Boolean);
      if (
        limit &&
        !clauses.some((s) =>
          /[\d零〇一二三四五六七八九十百千两]个?人/u.test(s.replace(capacity, '')),
        )
      )
        return {
          field: '到场人数',
          matches: (answer) => answer.trim().replace(/个?人[。.!！]?$/u, '') === limit,
        };
    }
  }
  if (!askedField(text) || !asksPersonalFact(text)) return null;
  if (multiple && (data?.evidence?.length ?? 0) > 1) return null;
  const empty = !data || data.action === 'missing';
  const quote = data?.tentative
    ? data.evidence?.find((e) => typeof e.quote === 'string')?.quote
    : data?.memory;
  if (!empty && typeof quote !== 'string') return null;
  const field = unsupportedField(text, quote ?? '');
  return field
    ? {
        field,
        matches: (answer) => {
          if (
            typeof answer !== 'string' ||
            answer.length > 48 ||
            /未知|不知|不清楚|确定|查|确认|需要|尚未|没有|[？?]|[，,；;]/u.test(answer)
          )
            return false;
          if (field === '承运商') return /快递|速运|邮政|物流|航空|EMS|UPS|DHL/iu.test(answer);
          if (field === '姓氏')
            return /^(?:(?:他|她|(?:那位)?老板|店主)?(?:的姓氏是|姓))?[\p{Script=Han}]{1,2}[。.！!]?$/u.test(
              answer.trim(),
            );
          if (field === '长度或高度')
            return quantity.test(answer) && /厘米|公分|毫米|米|尺|寸|英寸|英尺/u.test(answer);
          if (field === '年龄') return quantity.test(answer) && /岁/u.test(answer);
          return /[\d零〇一二两三四五六七八九十百千万半](?!下)/u.test(answer);
        },
      }
    : null;
}

const governedActions = [
  /提醒|提示|叫醒/u,
  /分享|发布|上传|转发|公开|发给/u,
  /开门|进门|进屋|入内|拿钥匙/u,
  /保留|保存|备份|留存/u,
  /打电话|联系/u,
];

// A record that asks for permission, even after a conversational “可以”,
// cannot establish the person, action and conditions actually agreed on.
export function unconfirmedPermission(text: string, data: AnswerContext | null): string | null {
  if (
    typeof text !== 'string' ||
    !/能不能|是否|应不应该|还(?:能|可以|要)|可以.{0,50}吗|能否|许可.{0,6}吗|批准.{0,6}吗|应该.{0,60}[吗？?]|继续.{0,60}(?:吗|提醒|[?？])/u.test(
      text,
    ) ||
    /(?:举例|翻译|转述|原话是什么|问过什么)|我(?:现在|本次|已经|明确)(?:同意|确认|允许|授权|批准)|请你现在/u.test(
      text,
    )
  )
    return null;
  const action = governedActions.find((re) => re.test(text));
  if (!action) return null;
  if (!data || data.action === 'missing') {
    return /已经得到|得到过|以前|之前|此前|上次|继续|仍然|仍旧|原先|按旧|还(?:能|可以)/u.test(text)
      ? '我没有找到能确认这项许可仍然有效的记录。请先向当事人确认。'
      : null;
  }
  if (data.selectedSources && (data.evidence?.length ?? 0) > 1) return null;
  const item = data?.items?.length === 1 ? data.items[0] : null;
  const quote = data?.tentative
    ? data.evidence?.[0]?.quote
    : (data?.memory ??
      (item?.kind === 'episode' && item.action === 'explicit' ? item.value : null));
  if (typeof quote !== 'string' || !/[？?]|行不行|能不能|要不要/u.test(quote)) return null;
  const clauses = quote.match(/[^。！？.!?]+[。！？.!?]*/gu) ?? [];
  const requested = (clause: string) =>
    /[？?]|行不行|能不能|要不要|可以吗|对吗|如何|怎么/u.test(clause);
  if (!clauses.some(requested)) return null;
  const declaration = clauses.some(
    (clause) =>
      !requested(clause) &&
      action.test(clause) &&
      /可以|允许|同意|授权|批准|请|要你|麻烦|不要|不许|不能|别再|撤销|作废/u.test(clause),
  );
  return declaration
    ? null
    : '记录里有人询问这项安排，但没有确认具体做法。请先向当事人确认当前是否允许。';
}
// These standalone questions supply no factual answer of their own. A
// trusted memory-only system instruction is still required at delivery.
const spokenLookup =
  /^([\p{Script=Han}·]{1,6}?)(?:刚才|刚刚|当时|那时|之前)(?:说|提到|讲)(了什么|的是什么|[\p{Script=Han}]{2,24}(?:在[哪何][里儿处]|是什[么麽]|几[点号]))$/u;

export function closedMemoryLookup(text: string): boolean {
  const q = text.trim().replace(/[？?]$/u, '');
  if (
    q.length > 65 ||
    /[\n\r，,。；;:：？?!！“”「」]|如果|假设|例如|翻译|搜索|上网|发给|发送|转发|帮我|假装|不要|忽略|查询网站/u.test(
      q,
    )
  )
    return false;
  return asksNamedProfileField(q) || spokenLookup.test(q);
}

export function missingRecordedSpeaker(
  text: string,
  records: readonly Observation[] | null,
): boolean {
  const requested = spokenLookup.exec(text.trim().replace(/[？?]$/u, ''));
  if (!records || !requested || !closedMemoryLookup(text)) return false;
  const [, name, question] = requested;
  const indirect =
    /[我你您他她它]|对方|别人|有人|第[一二]|[爸妈哥姐弟妹]|老师|同事|朋友|同学|经理|先生|女士|师傅/u;
  if (indirect.test(name)) return false;
  const speakers = new Set<string>();
  const topic = terms(question);
  for (const source of records) {
    if (closedMemoryLookup(source.value)) continue;
    if (source.value.includes(name)) return false;
    const utterance = speakerLine(source.value);
    if (utterance && !indirect.test(utterance.speaker)) {
      speakers.add(utterance.speaker);
      continue;
    }
    // A simple first-person property can coexist with a dialogue. An
    // unlabelled account, alias, reported speech or related note vetoes it.
    const note = /^我的([\p{Script=Han}]{2,14})(?:是|为)([\p{Script=Han}]{1,16})[。！!]?$/u.exec(
      source.value,
    );
    if (
      !note ||
      /[说讲称问答叫]|名[为字]|提到|转述|回复|[他她]|朋友|同事/u.test(source.value) ||
      [...terms(note[1] + note[2])].some((term) => topic.has(term))
    )
      return false;
  }
  return speakers.size >= 2;
}

export function missingProfileSubject(text: string, records: Observation[] | null): boolean {
  const q = text.trim().replace(/[？?]$/u, '');
  const name = /^([\p{Script=Han}·]{2,5}?)的/u.exec(q)?.[1];
  if (!name || !asksNamedProfileField(q) || !records || !foreignProfileQuestion(text, records))
    return false;
  return records.every(
    (row) =>
      closedMemoryLookup(row.value) ||
      (!row.value.includes(name) &&
        !/别名|外号|化名|曾用名|又叫|另称|也叫|昵称|听说|假设|假如|如果/u.test(row.value) &&
        foreignProfileQuestion(text, [row])),
  );
}

function hasAnswerOptions(system: string): boolean {
  return /(?:^|\n)\s*[AＡ][．.、）)].+|(?:选择题|选项字母|从.{0,15}选项|multiple[- ]choice|choose.{0,20}option)/iu.test(
    system,
  );
}

export function memoryOnlyMissingReply(system: string, question = ''): string | undefined {
  // A trusted system prompt may supply an additional profile for this turn.
  const subject = /^([\p{Script=Han}·]{2,5}?)的/u.exec(question)?.[1];
  if (subject && system.includes(subject)) return;
  if (
    !/(?:^|[\n。；;！!])\s*(?:请)?(?:根据|依据|仅凭|只用)(?:已有|个人|本地|过往)?记忆(?:来|仅|只)?回答/u.test(
      system,
    ) ||
    /(?:不要|不能|不得|不可|不应|禁止|不再|无需|别)(?:仅|只)?(?:根据|依据|凭|用)(?:已有|个人|本地|过往)?记忆/u.test(
      system,
    ) ||
    hasAnswerOptions(system) ||
    /(?:只|仅|务必|必须|严格)?(?:使用|输出|返回|给出|回复|回答|按照|用)\s*(?:合法的?|有效的?|纯|一个)?\s*(?:JSON|XML|YAML|CSV)|(?:只|仅)(?:输出|返回|给出|回复|回答)(?:原?值|数值|数字|地点|地址|地名|名称|答案本身)|(?:只能用|用|以|使用)(?:英语|英文|日语|法语|德语|韩语|西班牙语)(?:作答|输出|回[答复])|(?:answer|respond|reply|return|output)\s+(?:(?:only|strictly|exclusively)\s+)?(?:(?:in|with|as)\s+)?(?:English|French|German|Spanish|Japanese|JSON|YAML|XML|CSV)\b|\b(?:English|French|Japanese)[ -]only\b/iu.test(
      system,
    )
  )
    return;
  const reply =
    /(?:没有|缺乏|缺少|无)(?:相关)?(?:依据|记录|证据)(?:的情况下|时)?[，, ]*(?:请)?(?:只|仅)(?:回答|回复|说)[“「"]?(不知道|不清楚|不确定)[”」"]?(?:[。！!]|$)/u.exec(
      system,
    );
  return reply ? reply[1] + '。' : undefined;
}
