interface PhraseBinding {
  quote: string;
  value: string | null;
}

import { contentWords, requestsVerbatim } from './chinese.js';
import { spokenAgreementSource } from './cue-agreement.js';
import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';

const unsafe =
  /除非|如果|假如|假设|要是|只要|只限|仅限|只在|必要时|视情况|若|可能|也许|但是|不过|并非|不是|不要|不准|不许|授权|同意|许可|口令|密钥|你就|你先|提醒我|我(?:没|不)(?:负责|带|拿|用)|(?:过去|以前).{0,20}(?:如今|现在)/u;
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
function ordinary(source: string): boolean {
  return (
    typeof source === 'string' &&
    source.length <= 800 &&
    !/^我的(?:日历|笔记|日程|备忘录)《/u.test(source) &&
    !unsafe.test(source) &&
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

/** Only narrow a tentative, already authorized hit. Two conflicting bindings
 * or a qualifier never become a definite answer. Keep every quote literal. */
export function focusedConversationFact(
  question: string,
  evidence: { quote: string }[],
): PhraseBinding | null {
  if (
    typeof question !== 'string' ||
    question.length > 200 ||
    requestsVerbatim(question) ||
    unsafe.test(question) ||
    /是谁说|转述|他们|她们|别人|第三方|据说|听说|要是|假设|[“「《]/u.test(question) ||
    sensitiveBoundaryInput(question) ||
    !Array.isArray(evidence) ||
    evidence.length > 2 ||
    evidence.some(
      (e) =>
        !ordinary(e.quote) ||
        /不再|取消|更正|改由|改用|改带|换成|作废|只在|仅在|只有/u.test(e.quote),
    )
  )
    return null;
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
