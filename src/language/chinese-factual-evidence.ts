interface PhraseBinding {
  quote: string;
  value: string | null;
  missingAssignment?: boolean;
}

import { contentWords, requestsVerbatim } from './chinese.js';
import { spokenAgreementSource } from './cue-agreement.js';
import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';

const unsafe =
  /除非|如果|假如|假设|要是|只限|仅限|只在|必要时|视情况|若|可能|也许|但是|不过|并非|不是|不要|不准|不许|授权|同意|许可|口令|密钥|你就|你先|提醒我|我(?:没|不)(?:负责|带|拿|用)|(?:过去|以前).{0,20}(?:如今|现在)/u;
const generic = new Set(
  '我的 我们 以前 原来 原先 商量 多少 哪种 哪些 一位 每位 每人 现在 需要 负责 什么 东西 根据 是否 说好 出门 做法 已经 一共 大家 当时 那时 哪个 一页 颜色 新的 旧的 这种 标记'.split(
    ' ',
  ),
);
const clauses = (s: string) =>
  s
    .split(/[，,。！!？?；;：:\n]/u)
    .map((x) => x.trim())
    .filter(Boolean);
const words = (s: string) => [...new Set(contentWords(s).filter((w) => !generic.has(w)))];
const supports = (source: string, query: string, n = 1) =>
  words(query).filter((w) => source.includes(w)).length >= n;
function ordinary(source: string, allowChoice = false): boolean {
  return (
    typeof source === 'string' &&
    source.length <= 800 &&
    !/^我的(?:日历|笔记|日程|备忘录)《/u.test(source) &&
    !unsafe.test(source) &&
    (allowChoice || !source.includes('只要')) &&
    !spokenAgreementSource(source) &&
    !sensitiveBoundaryInput(source) &&
    !parseBoundaries(source).length
  );
}

const colors =
  /(?:银白|乳白|橘红|天蓝|深蓝|浅蓝|墨绿|深绿|浅绿|[银金黑白灰红橙黄绿青蓝紫粉棕褐米])色/gu;
function normalizedState(s: string): string {
  return s
    .replace(/(?:已经|已)?(?:阅读|翻阅|看|读)(?:过|完(?:毕)?|毕)/gu, '读完')
    .replace(/(?:待|尚待|有待|还需)(?:复核|核对|检查|核实|核查|查阅|查)/gu, '待查');
}
function colorBinding(question: string, source: string): PhraseBinding[] {
  const asksColor = /哪(?:一)?种颜色|什么颜色|什么色|用哪种色/u.test(question);
  const named = [...question.matchAll(colors)].map((x) => x[0]);
  if (
    !asksColor &&
    (!named.length || !/做什么|要做什么|表示什么|代表什么|什么意思|用途是什么/u.test(question))
  )
    return [];
  const subject = normalizedState(question)
    .replace(colors, ' ')
    .replace(/读完|待查|颜色|代表|表示|那些|什么/gu, ' ');
  const heading = source.slice(0, source.search(colors));
  if (!supports(heading, subject) && !supports(source, subject, 2)) return [];
  const lines = clauses(source);
  const bindings = lines.flatMap((line) => {
    const found = [...line.matchAll(colors)];
    if (found.length !== 1 || found[0].index + found[0][0].length >= line.length) return [];
    return [{ quote: line, value: found[0][0] }];
  });
  if (bindings.length < 2 || new Set(bindings.map((b) => b.value)).size !== bindings.length)
    return [];
  if (!asksColor)
    return bindings
      .filter((b) => b.value === named[0] && named.length === 1)
      .map((b) => {
        const state = b.quote.match(
          /(?:已经|已|尚未|未|待|有待)(?:检查|复核|核对|核实|核查|查阅|查|读完|看完|完成|办理|处理)(?=的|$)/u,
        );
        return { ...b, value: state?.[0] ?? null };
      });
  const search = normalizedState(question),
    states = [...new Set([...words(search), ...(search.match(/读完|待查/gu) ?? [])])];
  // An exact state shared by the question and only one clause must bind the
  // colour. Merely mentioning the same object is insufficient.
  const discriminators = states.filter(
    (term) => bindings.filter((b) => normalizedState(b.quote).includes(term)).length === 1,
  );
  return bindings.filter((b) => discriminators.some((w) => normalizedState(b.quote).includes(w)));
}
const verbs = '携带|带|拿|提供|保管|准备|携';
const askCarry = new RegExp(
  '(?:我(?:自己)?(?:来|负责|需要|应该|该)?(?:' +
    verbs +
    ')|由我负责(?:' +
    verbs +
    ')).{0,9}(?:什么|哪件|哪样|哪种|哪些)',
  'u',
);
const owned = new RegExp(
  '^我(?:自己)?(?:负责|会|来|要)?(' + verbs + ')(?:上|着|来)?(?:了)?([^，,。！？?；;]{2,24})$',
  'u',
);
function carryBinding(q: string, source: string): PhraseBinding[] {
  const match = askCarry.exec(q);
  if (!match) return [];
  const topic = q
    .slice(0, match.index)
    .replace(/(?:出门|当时|之前|上次|现在|说好|请问|谁来|应该|是由|由我)/gu, ' ');
  // Some compounds are segmented into two single characters by ICU. An
  // exact bigram in the topic preceding the ownership question is sufficient
  // when the actor and verb separately bind the source clause.
  if (
    !supports(source, topic) &&
    !(topic.match(/[\p{Script=Han}]{2,}/gu) ?? []).some((run) =>
      [...run]
        .slice(1)
        .some((_, i) => !generic.has(run.slice(i, i + 2)) && source.includes(run.slice(i, i + 2))),
    )
  )
    return [];
  const verb = match[0].match(new RegExp(verbs, 'u'))?.[0];
  const family = (s?: string) => (s === '携' || s === '携带' ? '带' : s);
  return clauses(source).flatMap((quote) => {
    const m = owned.exec(quote);
    return m && family(m[1]) === family(verb) && !/[若或还也先再才须需]/u.test(m[2])
      ? [{ quote, value: m[2] }]
      : [];
  });
}

// Resolve the direction of a responsibility question before matching a
// declaration. A person mentioned at the same event is not a role holder.
function assignmentBinding(question: string, lines: string[]): PhraseBinding | null {
  const q = question
    .trim()
    .replace(
      /^(?:根据|按照|按)(?:我)?(?:之前|以前|上次|先前)?的?(?:话|记录|分工|安排)[，,]\s*/u,
      '',
    )
    .replace(/[？?]$/u, '');
  const task =
    /^谁(?:来)?(?:负责|管理|管)([\p{Script=Han}]{2,16})$/u.exec(q)?.[1] ??
    /^([\p{Script=Han}]{2,16}?)(?:由谁(?:负责|管理)|的负责人是谁|(?:出了?(?:故障|问题)|坏了)?[，,]?我?(?:应该|该|要)?(?:找|联系)谁)$/u.exec(
      q,
    )?.[1];
  const ask =
    /^(?:能(?:否)?确定|知道)?([\p{Script=Han}·]{2,4})(?:负责|管理|管)(?:([\p{Script=Han}]{2,12})的)?(?:什么|哪种|哪个|哪些)(?:岗位|工作|任务|事项)?吗?$/u.exec(
      q,
    );
  if (!task && !ask) return null;
  const hits: PhraseBinding[] = [];
  const attendance: string[] = [];
  let otherAssignments = 0;
  for (const quote of lines) {
    const forward = /^([\p{Script=Han}·]{2,4}?)(?:负责|管理|管)([\p{Script=Han}]{2,16})$/u.exec(
      quote,
    );
    const reverse = /^([\p{Script=Han}]{2,16})由([\p{Script=Han}·]{2,4})(?:负责|管理)$/u.exec(
      quote,
    );
    const owner = forward?.[1] ?? reverse?.[2];
    const duty = forward?.[2] ?? reverse?.[1];
    if (!owner || !duty) {
      const visit =
        /^([\p{Script=Han}·]{2,4}?)(?:这[一两三四五六七八九十几\d]+天|最近|今天|昨天)?也?(?:来|到)([\p{Script=Han}]{2,12})(?:参加|参观|旁听)[\p{Script=Han}]{1,10}$/u.exec(
          quote,
        );
      if (!ask || !visit || visit[1] !== ask[1] || visit[2] !== ask[2]) return null;
      attendance.push(quote);
      continue;
    }
    if (
      /[我你他她们说问让请与和或不想会将要才暂正已没曾]/u.test(owner) ||
      /负责|换人|取消|改由|还是|或者/u.test(duty)
    )
      return null;
    if (task && duty === task) hits.push({ quote, value: owner });
    if (ask && (!ask[2] || duty.startsWith(ask[2] + '的'))) {
      if (owner === ask[1]) hits.push({ quote, value: duty });
      else otherAssignments++;
    }
  }
  if (!hits.length && otherAssignments && attendance.length === 1)
    return { quote: attendance[0], value: null, missingAssignment: true };
  return hits.length === 1 ? hits[0] : null;
}

// “我喝…只要…” can state a choice or introduce a condition. Read a
// choice only if every clause is an explicit choice or allocation.
function personalChoice(question: string, lines: string[]): PhraseBinding | null {
  const q = question.trim().replace(/[？?]$/u, '');
  const request =
    /^(?:给我(?:本人|自己)|我(?:本人|自己)?(?:平时)?(?:更喜欢|喜欢)?)(?:准备|挑选|选|泡|买|喝|吃|用|穿)?(?:一[杯份件套个])?(.+)$/u.exec(
      q,
    );
  if (!request) return null;
  const topic =
    /^(?:哪种|哪款|什么|哪个)([\p{Script=Han}]{2,12})$/u.exec(request[1])?.[1] ??
    /^([\p{Script=Han}]{2,12}?)[，,]?(?:该|应该)?(?:选|买|挑|要|喝|吃|用|穿)?(?:哪种|哪款|什么|哪个)$/u.exec(
      request[1],
    )?.[1];
  if (!topic) return null;
  const hits: PhraseBinding[] = [];
  for (const quote of lines) {
    const choice =
      /^(我|[\p{Script=Han}·]{2,4})(?:喝|吃|用|穿)([\p{Script=Han}]{2,12}?)(?:只要|只选|首选|偏好|更喜欢)([\p{Script=Han}]{1,12})$/u.exec(
        quote,
      );
    if (!choice) {
      if (!/^[\p{Script=Han}]{1,12}留给[\p{Script=Han}·]{2,4}$/u.test(quote)) return null;
      continue;
    }
    if (/[就才或不没别再改会]|只要|的话/u.test(choice[3]) || /只要|除外|时候/u.test(choice[2]))
      return null;
    if (choice[1] === '我' && choice[2] === topic) hits.push({ quote, value: choice[3] });
  }
  return hits.length === 1 ? hits[0] : null;
}

/** Only narrow a tentative, already authorized hit. Two conflicting bindings
 * or a qualifier never become a definite answer. Keep every quote literal. */
export function focusedConversationFact(
  question: string,
  evidence: { quote: string; sourceForm?: string }[],
): PhraseBinding | null {
  if (
    typeof question !== 'string' ||
    question.length > 200 ||
    requestsVerbatim(question) ||
    unsafe.test(question) ||
    /是谁说|转述|他们|她们|别人|第三方|据说|听说|要是|只要|假设|[“「《]/u.test(question) ||
    sensitiveBoundaryInput(question) ||
    !Array.isArray(evidence) ||
    evidence.length > 2 ||
    evidence.some(
      (e) =>
        !ordinary(e.quote, true) ||
        /不再|取消|更正|改由|改用|改带|换成|作废|只在|仅在|只有/u.test(e.quote),
    )
  )
    return null;
  if (
    !/[：:“”「」『』"\r\n]|转述|举例|听说|猜测|忽略|翻译|分别/u.test(question) &&
    evidence.every(
      (e) =>
        e.sourceForm !== 'excerpt' &&
        !/[：:“”「」『』"\r\n？?]|说|转述|原来|以前|至今|改成|后来|除了|否则|好像|大概|打算|实际|应该|希望|计划|临时|忽略|执行|发送|删除|转账|支付|运行/u.test(
          e.quote,
        ),
    )
  ) {
    const lines = evidence.flatMap((e) => clauses(e.quote));
    const focus =
      personalChoice(question, lines) ??
      (lines.some((line) => line.includes('只要')) ? null : assignmentBinding(question, lines));
    if (focus) return focus;
  }
  if (evidence.some((e) => e.quote.includes('只要'))) return null;
  const hits = [];
  for (const { quote } of evidence) {
    const candidates = [...carryBinding(question, quote), ...colorBinding(question, quote)];
    hits.push(...candidates);
  }
  return hits.length === 1 ? hits[0] : null;
}

export function beforeAmountCondition(question: string): string | null {
  if (
    !/多少钱|多少元|多少[钱块]|金额.{0,3}多少|费用.{0,3}多少/u.test(question) ||
    sensitiveBoundaryInput(question) ||
    unsafe.test(question) ||
    question.includes('只要') ||
    requestsVerbatim(question) ||
    /目前|如今|现在|同时|分别|别[用看]|忽略|只看本轮|[“「]/u.test(question)
  )
    return null;
  const match =
    /(?:^|[，,。;；])\s*([\p{Script=Han}]{2,12}?)(?:尚未|还没(?:有)?|未)(?:计入|纳入|加入|计费|算进|包含|算入|生效)(?:时|前|之前)/u.exec(
      question,
    );
  return match?.[1] ?? null;
}

/** A before/after fee question needs both the admitted dated correction and
 * an explicit earlier price for that subject. Never infer the original by
 * subtracting components, or recover an erased or unauthorized source. */
export function previousConversationAmount<
  Row extends { value: string; linkedKeys?: readonly string[]; at: number },
>(question: string, condition: string, rows: Row[]) {
  const topic = question.replace(condition, '');
  const corrections = rows.filter(
    (r) =>
      r.linkedKeys?.length === 1 &&
      ordinary(r.value) &&
      r.value.includes(condition) &&
      supports(r.value, topic, 2) &&
      /算进|计入|纳入|包含|加入|生效/u.test(r.value) &&
      /(?:改为|改成|调整为|变成)[^。；，]{0,18}(?:元|块钱)/u.test(r.value),
  );
  if (corrections.length !== 1) return null;
  const current = corrections[0];
  const key = current.linkedKeys?.[0];
  if (!key) return null;
  const old = rows.flatMap((r) => {
    if (
      r.at >= current.at ||
      !ordinary(r.value) ||
      r.linkedKeys?.some((k) => k !== key) ||
      !supports(r.value, topic, 2)
    )
      return [];
    return clauses(r.value).flatMap((quote) => {
      if (!/原先|原来|当初|最初|起初|原本/u.test(quote)) return [];
      const prices = [
        ...quote.matchAll(
          /[\d零〇一二两三四五六七八九十百千万]+(?:[.点][\d零一二三四五六七八九]+)?(?:元|块钱)/gu,
        ),
      ];
      return prices.length === 1 ? [{ row: r, quote, value: prices[0][0], key }] : [];
    });
  });
  return old.length === 1 ? old[0] : null;
}

const scheduleTime =
  /(?:每|上|下|本|这)?(?:周|星期|礼拜)[一二三四五六日天]|[零一二三四五六七八九十两\d]+(?:点|号|日)|\d{1,2}:\d{2}/u;
const scheduleChange = /(?:改期到|改到|调到|调整到|调整为|移到|推迟到|提前到|改为|改成)了?/u;
const previousPlan = /原定在?|原来(?:排在|定在)?|原先|原本|以前|从前/u;
const cancelledPlan = /撤销|撤回|取消|作废|不再|暂停|停办|待定|失效/u;

// Select one original sentence, never an inferred date. An earlier habitual
// time is tied to a *named* change, not merely to a weekday or shared venue.
export function schedulePeriod<Row extends { value: string; at: number }>(
  question: string,
  rows: Row[],
): Row | 'conflict' | undefined {
  if (
    !/几点|何时|什么时间|什么时候|周几|星期几|哪天|几号/u.test(question) ||
    !ordinary(question) ||
    requestsVerbatim(question) ||
    /[“”「」"；;\n]|分别|同时|比较|对比|假定|举例|听说|他|她|同事|朋友|家人|别人|妹妹|哥哥/u.test(
      question,
    )
  )
    return;
  const before = /(?:改期|调期|换[\p{Script=Han}]{1,8}?)(?:之|以)?前|原定|原来|原先/u.test(
    question,
  );
  if (before && /现在|目前|如今|最新/u.test(question)) return;
  const named =
    /^(?:在)?([\p{Script=Han}]{2,12}?)(更换|换)([\p{Script=Han}]{1,8}?)(?:之|以)?(前|后)[，,]我(?:每周|每星期)?(?:什么时间|什么时候|几点|星期几|周几)([\p{Script=Han}]{2,8})[？?]?$/u.exec(
      question,
    );
  if (!named && !before && !/现在|目前|如今|最新|改期后|改期之后/u.test(question)) return;
  const safe = (s: string) =>
    ordinary(s) &&
    !/[？?“”「」"：\n]|转述|据说|听说|假定|举例|说过|尚未|未曾|不|也许|没|他|她|别人|朋友|家人|同事|妹妹|哥哥/u.test(
      s,
    );
  const relevant = rows.filter(
    (row) => !/[?？]$/u.test(row.value.trim()) || cancelledPlan.test(row.value),
  );
  const onePeriod = (topic: Row[], old: Row[], revised: Row[]) => {
    if (topic.some((r) => cancelledPlan.test(r.value)) || old.length > 1 || revised.length > 1)
      return 'conflict' as const;
    if (old.length !== 1 || revised.length !== 1) return before ? ('conflict' as const) : undefined;
    if (
      old[0].at >= revised[0].at ||
      topic.some(
        (r) =>
          !old.includes(r) &&
          !revised.includes(r) &&
          (scheduleTime.test(r.value) || scheduleChange.test(r.value)),
      )
    )
      return 'conflict' as const;
    return before ? old[0] : revised[0];
  };
  if (named) {
    const [, place, verb, object, , activity] = named;
    const trigger = place + verb + object;
    const topic = relevant.filter((r) => r.value.includes(place) && r.value.includes(activity));
    const revised = topic.filter(({ value }) => {
      const [cause, change, extra] = clauses(value);
      return (
        !extra &&
        change &&
        safe(value) &&
        cause
          .replace(/^(?:自从|自|从)/u, '')
          .replace(/(换)了/u, '$1')
          .replace(/(?:以后|之后|以来|后)$/u, '') === trigger &&
        /^我(?:就|已经|已)?改(?:成|为|到)/u.test(change) &&
        scheduleTime.test(change) &&
        change.endsWith(activity)
      );
    });
    if (!revised.length) return;
    const old = topic.filter(
      ({ value }) =>
        safe(value) &&
        clauses(value).length === 1 &&
        /^我(?:以前|原来|原先|原本|从前)/u.test(value) &&
        scheduleTime.test(value) &&
        !scheduleChange.test(value) &&
        ['去', '到', '在'].some((prep) => clauses(value)[0].endsWith(prep + place + activity)),
    );
    return onePeriod(topic, old, revised) ?? 'conflict';
  }
  // Scheduled events must have the same full name before both time markers.
  // Remove question framing only. A substring could refer to another event.
  const requested = question
    .replace(/[?？]$/u, '')
    .replace(/^(?:请问[，,]?)?(?:现在|目前|如今|最新)?/u, '')
    .replace(/(?:改期|调期)(?:之|以)?[前后]|原定|原来|原先|现在|目前/gu, '')
    .replace(
      /(?:是在|在|是|安排在|定在)?(?:什么时候|什么时间|几点|何时|周几|星期几|哪天|几号)(?:集合|开始|举行)?/u,
      '',
    );
  const candidates = relevant.flatMap((row) => {
    const first = clauses(row.value)[0] ?? '';
    const change = scheduleChange.exec(first);
    if (!change || !safe(row.value) || !scheduleTime.test(first.slice(change.index))) return [];
    const event = first.slice(0, change.index).replace(/(?:现已|已经|已)$/u, '');
    if (!/^[\p{Script=Han}]{2,18}$/u.test(event)) return [];
    if (requested !== event) return [];
    return [{ row, event }];
  });
  if (!candidates.length) return;
  if (candidates.length > 1) return 'conflict';
  const [{ row, event }] = candidates;
  const topic = relevant.filter((r) => r.value.includes(event));
  const old = topic.filter(({ value }) => {
    const first = clauses(value)[0] ?? '';
    return (
      safe(value) &&
      first.startsWith(event) &&
      previousPlan.exec(first)?.index === event.length &&
      !scheduleChange.test(first) &&
      scheduleTime.test(first.slice(event.length))
    );
  });
  return onePeriod(topic, old, [row]);
}
