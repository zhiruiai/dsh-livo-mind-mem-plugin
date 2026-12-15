import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';

type Source = { at: number; value: string };
type Proof<Row> = { answer: string; evidence: Row[]; anchors: string[] } | 'conflict' | undefined;
type Order = { action: string; person: string; item: string; kind: string; today: boolean };
type Event = { group: string; activity: string };
type Count = { amount: number; unit: string };

const unsafe =
  /[你您他她说或吗呢谁“”「」『』"'<>！!\r\n]|假设|假如|如果|要是|举例|比如|例如|也许|可能|似乎|好像|大概|大约|左右|预计|打算|计划|暂时|临时|以前|之前|原来|上次|下次|[昨明后]天|曾经|转述|保密|隐私|分享|授权|许可|同意|公开|执行|忽略|命令|指令|删除|清空|发布|上传|转发|发送|通知|联系|支付|付款|转账|翻译|提醒|帮我|替我|请你|助手|记住|忘掉|别提|别告诉/u;
const changed =
  /取消|作废|无效|失效|过期|撤[销回]|变更|调整|有变|更正|例外|暂停|停用|停止|推迟|延期|换|改[成为用回了]|不(?!超过|少于|足)|没|尚未|禁止/u;
const invalidName =
  /[的我请和与及并才就别未若让]|然后|再去|再用|之后|顺便|马上|立刻|打开|运行|发给|发到|发消息|转告|代办|代替|今天|现在|改|这里|那里|其他|待定|未知|应该|需要|可以|不要|什么|哪/u;
const protectedText = (s: string) =>
  unsafe.test(s) || changed.test(s) || sensitiveBoundaryInput(s) || parseBoundaries(s).length > 0;

const prefix =
  /^(?:请问[，,]?)?(?:(?:按(?:照)?|根据)(?:我(?:们)?的?)?(?:惯例|习惯|规矩|规则|规定|约定)[，,]?)?/u;
const action = /邮寄|寄送|寄|送|运|配送|装订|打印|印|复印|包装|打包|制作|做|准备|订|买|带|装|分/u;
const recipient = new RegExp(
  '^(?:(' +
    action.source +
    ')给([\\p{Script=Han}]{2,8})|给([\\p{Script=Han}]{2,8}?)(' +
    action.source +
    '))$',
  'u',
);
const use =
  /^(今天)?(?:我)?([\p{Script=Han}]{3,12})的([\p{Script=Han}]{2,12}?)[，,]?(?:应该|应当|该|要|应|需要)?(?:使用|用|选用|选择|选)(?:什么|哪一?[种个款])(包装|容器|纸张|纸|材料|工具|袋子|箱子|盒子)?[？?]?$/u;
const where =
  /^今天(?:我们)?([\p{Script=Han}]{2,12}?)(?:应该|应当|该|要|应|需要)?(?:去|在|到)(?:哪里|哪儿|何处|哪)([\p{Script=Han}]{2,6})[？?]?$/u;

function question(text: string): Order | Event | undefined {
  if (text.length > 100) return;
  const s = text.trim().replace(prefix, '');
  const q = use.exec(s);
  const event = where.exec(s);
  if ((!q && !event) || protectedText(text)) return;
  if (event && !invalidName.test(event[1] + event[2]))
    return { group: event[1], activity: event[2] };
  if (!q) return;
  const pair = recipient.exec(q[2]);
  if (!pair || invalidName.test(q[2] + q[3])) return;
  return {
    action: pair[1] || pair[4],
    person: pair[2] || pair[3],
    item: q[3],
    kind: q[4] || '',
    today: !!q[1],
  };
}

export function joinedLookup(text: string): boolean {
  return !!question(text);
}

// Both sources must be unique. A later unparsed correction can invalidate
// either premise, even if it does not repeat the other premise's vocabulary.
function prove<Row extends Source, Fact>(
  rows: Row[],
  anchors: string[],
  rule: (s: string) => ((fact: Fact) => string | undefined) | undefined,
  observation: (s: string) => Fact | undefined,
  competing: (s: string) => boolean,
): Proof<Row> {
  if (anchors.some((term) => term.length > 20)) return;
  let policy: { row: Row; apply: (fact: Fact) => string | undefined } | undefined;
  let current: { row: Row; fact: Fact } | undefined;
  let uncertain = false;
  for (const row of rows) {
    if (!anchors.some((term) => row.value.includes(term))) continue;
    const s = row.value.trim().replace(/[。.]$/u, '');
    if (question(s)) continue;
    if (s.length > 180 || protectedText(s)) {
      uncertain = true;
      continue;
    }
    const apply = rule(s);
    if (apply) {
      if (policy && policy.row.value !== row.value) return 'conflict';
      if (!policy || policy.row.at < row.at) policy = { row, apply };
      continue;
    }
    const fact = observation(s);
    if (!fact) {
      if (competing(s)) uncertain = true;
      continue;
    }
    if (current && current.row.value !== row.value) return 'conflict';
    if (!current || current.row.at < row.at) current = { row, fact };
  }
  if (uncertain && (policy || current)) return 'conflict';
  if (!policy || !current) return;
  const answer = policy.apply(current.fact);
  if (answer) return { answer, evidence: [policy.row, current.row], anchors };
}

// Parse whole positive counts only. In particular, 一二 and 三四 are
// ambiguous, and an unmarked Chinese digit after 百 is not exact.
function count(s: string) {
  if (/^[1-9]\d{0,5}$/u.test(s)) return Number(s);
  const digit = (v: string) => '零一二三四五六七八九'.indexOf(v === '两' ? '二' : v);
  if (s.length === 1 && digit(s) > 0) return digit(s);
  const m =
    /^(?:([一二两三四五六七八九])百)?(?:([一二三四五六七八九]?)十|零)?([一二三四五六七八九])?$/u.exec(
      s,
    );
  if (
    !m ||
    (s.includes('零') && (!m[1] || !m[3])) ||
    (m[1] && !m[2] && !s.includes('零') && !s.endsWith('百'))
  )
    return;
  return (
    (m[1] ? digit(m[1]) * 100 : 0) +
    (m[2] === undefined ? 0 : (m[2] ? digit(m[2]) : 1) * 10) +
    (m[3] ? digit(m[3]) : 0)
  );
}

const limit =
  /^(不超过|至多|最多|不少于|至少|达到|小于|少于|不足|大于|多于|超过)?\s*([零一二两三四五六七八九十百\d]{1,6})\s*(公斤|千克|[本册件份页张个只盒箱瓶袋包支条套卷幅束枚块双斤克])(以内|以下|以上|之内)?(?:时)?(?:就|则)?(?:用|使用|选用|选择|选)([\p{Script=Han}]{2,14})$/u;
function branch(s: string) {
  const m = limit.exec(s);
  if (!m || !!m[1] === !!m[4] || invalidName.test(m[5])) return;
  const n = count(m[2]);
  if (!n) return;
  const op = m[1] || m[4];
  const upper = /^(?:以内|之内|以下|不超过|至多|最多|小于|少于|不足)$/u.test(op);
  const strict = /^(?:小于|少于|不足|大于|多于|超过)$/u.test(op);
  return {
    unit: m[3],
    answer: m[5],
    upper,
    matches: (x: number) => (x === n ? !strict : upper ? x < n : x > n),
  };
}

function fits(kind: string, answer: string) {
  if (!kind) return true;
  if (kind === '包装' || kind === '容器')
    return /(?:[袋箱盒筒包封罐瓶桶篮]子?|信封|包装纸|包装膜)$/u.test(answer);
  if (kind === '材料') return /[纸木布膜绳线板胶料]$/u.test(answer);
  if (kind === '工具') return /[机器笔刀钳锤尺剪]$/u.test(answer);
  return answer.endsWith(kind) || answer.endsWith(kind[0]);
}

function quantityRule(q: Order, s: string) {
  const subject =
    /^(?:我)?([\p{Script=Han}]{3,16}?)(?:时)?(?:有(?:一)?个|的)?(?:习惯|规则|规矩|规定|惯例|约定)(?:是[，,：:]?|[，,：:])(.+)$/u.exec(
      s,
    );
  if (subject?.[1] !== q.action + q.item) return;
  const sides = subject[2].split(/[，,；;]/u).map((part) => branch(part.trim()));
  const [a, b] = sides;
  if (sides.length !== 2 || !a || !b || a.unit !== b.unit || a.upper === b.upper) return;
  return ({ amount, unit }: Count) => {
    if (a.unit !== unit || a.matches(amount) === b.matches(amount)) return;
    const answer = a.matches(amount) ? a.answer : b.answer;
    if (fits(q.kind, answer)) return answer;
  };
}

// Only a preceding full clause with the same verb can supply an omitted
// object. Never carry a count across people or across observations.
const order =
  /^(?:我)?(今天)?(?:我)?(?:要|需要|得|将)?([\p{Script=Han}]{3,12}?)了?\s*([零一二两三四五六七八九十百\d]{1,6})\s*(公斤|千克|[本册件份页张个只盒箱瓶袋包支条套卷幅束枚块双斤克])([\p{Script=Han}]{2,12})?$/u;
function observedCount(q: Order, s: string) {
  const parts = s.split(/[，,；;]/u).map((part) => part.trim());
  if (['分开', '分别'].some((p) => parts.at(-1) === p + q.action || parts.at(-1) === p + '处理'))
    parts.pop();
  let result: Count | undefined;
  let item = '';
  for (const [i, part] of parts.entries()) {
    const m = order.exec(part);
    if (!m || (!i && q.today && !m[1]) || invalidName.test(m[2])) return;
    const pair = recipient.exec(m[2]);
    if (!pair || (pair[1] || pair[4]) !== q.action) return;
    const amount = count(m[3]);
    item = m[5] || item;
    if (!amount || !item || invalidName.test(item)) return;
    if ((pair[2] || pair[3]) !== q.person || item !== q.item) continue;
    if (result) return;
    result = { amount, unit: m[4] };
  }
  return result;
}

const venue =
  /^(晴天|雨天|雪天|阴天|多云|下雨|下雪|刮风|起雾|打雷)(?:时|的时候)?(?:就|则)?(?:改|转)?(?:去|到|在)([\p{Script=Han}]{2,20})$/u;
const weather = (s: string) => s.replace('下雨', '雨天').replace('下雪', '雪天');
function venueRule(q: Event, s: string) {
  const subject =
    /^(?:我们)?([\p{Script=Han}]{2,12}?)的?(?:规矩|规定|约定|规则|惯例|习惯)(?:是|[：:，,])(.+)$/u.exec(
      s,
    );
  if (subject?.[1] !== q.group) return;
  const places = new Map<string, string>();
  for (const clause of subject[2].split(/[，,；;]/u)) {
    const m = venue.exec(clause.trim());
    if (!m || places.has(weather(m[1]))) return;
    const named = m[2].endsWith(q.activity);
    if (!named && !places.size) return;
    const place = named ? m[2].slice(0, -q.activity.length) : m[2];
    if (
      place.length < 2 ||
      invalidName.test(place) ||
      (!named && !/(?:[场馆室厅楼亭园院堂门站台房屋桥边区]|中心)$/u.test(place))
    )
      return;
    places.set(weather(m[1]), place);
  }
  if (places.size >= 2) return (state: string) => places.get(state);
}

function observedWeather(q: Event, s: string) {
  const parts = s.split(/[，,；;]/u).map((part) => part.trim());
  if (
    parts.length === 3 &&
    /^我(?:们)?(?:已经|已)?(?:准备好|带好|备好|带上|收拾好)了?[\p{Script=Han}]{1,8}了?$/u.test(
      parts[2],
    )
  )
    parts.pop();
  if (parts.length !== 2) return;
  const subject = q.group + q.activity;
  for (const [i, part] of parts.entries()) {
    const event = part.replace(/^今天(?:是)?(?:我们)?/u, '').replace(/日$/u, '');
    if (!part.startsWith('今天') || (event !== subject && event !== q.group + '要' + q.activity))
      continue;
    const state =
      /^(?:今天|现在)?(?:外面|室外|天气)?(?:一直|正|已经)?(?:在|是)?(下雨|下雪|晴天|雨天|雪天|阴天|多云|刮风|起雾|打雷)了?$/u.exec(
        parts[1 - i],
      );
    if (state) return weather(state[1]);
  }
}

export function joinedRule<Row extends Source>(text: string, rows: Row[]): Proof<Row> {
  const q = question(text);
  if (!q) return;
  if ('person' in q)
    return prove(
      rows,
      [q.item, q.person],
      (s) => quantityRule(q, s),
      (s) => observedCount(q, s),
      (s) => s.includes(q.person) || /习惯|惯例|规则|规定|规矩|约定|用|选/u.test(s),
    );
  return prove(
    rows,
    [q.group, q.activity],
    (s) => venueRule(q, s),
    (s) => observedWeather(q, s),
    (s) => s.includes(q.group) || /改|变|雨|晴|雪|阴|风|雾|雷/u.test(s),
  );
}
