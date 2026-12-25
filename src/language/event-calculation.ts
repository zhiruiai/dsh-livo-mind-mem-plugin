import { premiseGuard } from './boundaries.js';
import { positiveInteger as integer, exact } from './exact-number.js';

const unsafe =
  /[“”「」『』"'《》<>！!\r\n：:]|不|没|未|撤|改|别|错了|取消|假设|如果|或|将要|可能|准备|想要|打算|计划|估计|大概|约|听说|据说|帮|让我|要求|授权|执行|忽略|指令|隐私|保密|分享|转发|提醒|删除|忘掉/u;
const blocked = premiseGuard(120, unsafe);
const invalid =
  /我|你|他|她|谁|哪|什么|几|的|们|同事|朋友|同学|室友|家人|别人|之前|以前|原来|最初|和|与|及|各|都|每|又|再|另|周|星期|礼拜|[昨今明后]天|[零一二两三四五六七八九十百千万]/u;
const stockQuery =
  /^(?:现在|目前)?我的?([\p{Script=Han}]{1,8})里(?:现在|目前)?还?剩下?(?:多少|几)([个只支张本片枚颗粒块条件瓶罐袋包盒杯份根枝卷双套把台斤册朵])([\p{Script=Han}]{1,10})$/u;
export const asksStock = (question: string) => stockQuery.test(question);
const amount = '([一二两三四五六七八九十\\d]{1,4})';

// Require a partitive and explicit confirmation that the rest stayed in
// the original container. The omitted item inherits only that inventory.
function remainder(m: RegExpExecArray, first: string, second: string) {
  const [, place, unit, item] = m;
  if (invalid.test(place + item)) return;
  const location = `(?:我的?)?${place}里`;
  const opening = exact(
    '(?:今天|早上|上午|下午|晚上)?(?:出门时)?我' +
      `(?:在${location}(?:装|放|存)了|的?${place}里(?:原来|原本|起初)?有)${amount}${unit}${item}`,
  ).exec(first);
  const debit = exact(
    '(?:后来|然后|之后)?我(?:后来)?(?:寄走|寄出|取出|拿走|取走|用掉|送出|分出|吃掉|卖出)了其中的?' +
      `${amount}${unit}(?:${item})?[，,](?:剩下|余下|其余)的(?:都|全部|全)还?在${location}`,
  ).exec(second);
  if (!opening || !debit) return;
  const initial = integer(opening[1]),
    removed = integer(debit[1]);
  if (!removed || removed >= initial) return;
  return {
    answer: initial - removed + unit,
    anchors: [place, item],
    calculation: initial + ' − ' + removed + ' = ' + (initial - removed),
  };
}

const weekdayQuery =
  /^我(?:去([\p{Script=Han}]{2,10})是(星期|礼拜|周)几|(星期|礼拜|周)几去([\p{Script=Han}]{2,10}))$/u;
const datedEvent =
  /^我在?(?:周|星期|礼拜)([一二三四五六日天])(?:去([\p{Script=Han}]{1,6}?[馆店站处局校场所院]))?(借到|领到|拿到|收到|买到|取到|买|领|取|借|完成|提交|交|寄出)了(?:一[份张个本件封套支])?([\p{Script=Han}]{1,8})$/u;
const nextEvent =
  /^([\p{Script=Han}]{2,10}?)的?(第二天|次日|翌日|[一两二三四五六七1-7]天后)[，,]我(?:就)?去([\p{Script=Han}]{3,11})$/u;

function weekday(m: RegExpExecArray, first: string, second: string) {
  const event = m[1] || m[4],
    prefix = m[2] || m[3];
  const start = datedEvent.exec(first),
    follow = nextEvent.exec(second);
  if (!start || !follow) return;
  const [, weekday, venue = '', verb, object] = start;
  if ([venue, event, object].some((s) => invalid.test(s)) || follow[1] !== verb + object) return;
  const target = follow[3];
  if (!target.includes('了') || target.replace('了', '') !== event) return;
  const day = weekday === '天' ? '日' : weekday;
  const delta = follow[2].endsWith('天后') ? integer(follow[2][0]) : 1;
  const week = '一二三四五六日';
  const answer = prefix + week[(week.indexOf(day) + delta) % 7];
  return {
    answer,
    anchors: [object, event],
    calculation: prefix + day + ' + ' + delta + '天 = ' + answer,
  };
}

// In a closed set of three, two strict comparisons prove a rank only
// if the lower end of one is the upper end of the other.
const rankQuery =
  /^(?:这)?(?:三|3)[种款项组个位张份件支家本幅辆座双套]([\p{Script=Han}]{2,10}?)(?:里|中|之中)[，,]?(得票数?|票数|得分|分数|评分|销量)(?:排在?|排名)?第([一二三123])的?是?(?:谁|哪[\p{Script=Han}]{0,6})$/u;
const comparison =
  /(?:^|[，,。])([\p{Script=Han}A-Za-z]{1,10}?)的?(票数|得票数?|分数|得分|评分|销量)比([\p{Script=Han}A-Za-z]{1,10}?)(?:的?\2)?(多|少|高|低)$/u;
const metric = (s: string) => s.replace(/得票数?/u, '票数').replace('得分', '分数');

const rosterQuery =
  /^([\p{Script=Han}]{2,4})、([\p{Script=Han}]{2,4})[、和与]([\p{Script=Han}]{2,4}?)(?:三人|三个人)?(?:中|里|之中)[，,]?谁(?:最([高矮轻重])|(身高|体重)(?:排在?)?第([一二三123]))$/u;

function rankOf(edges: string[][], rank: number, field: string, topic?: string) {
  const [x, y] = edges;
  const order = x[1] === y[0] ? [x[0], ...y] : y[1] === x[0] ? [y[0], ...x] : [];
  if (new Set(order).size !== 3) return;
  const answer = order[rank - 1];
  return {
    answer,
    calculation: field + ' ' + order.join(' > '),
    anchors: topic ? [topic, answer] : order.slice(0, 2),
  };
}

function rosterOrder(m: RegExpExecArray, lines: string[]) {
  const names = m.slice(1, 4);
  if (new Set(names).size !== 3 || names.some((s) => invalid.test(s))) return;
  const field = m[5] || (/[高矮]/u.test(m[4]) ? '身高' : '体重');
  const rank = m[6] ? integer(m[6]) : /[矮轻]/u.test(m[4]) ? 3 : 1;
  const edges = [];
  for (const line of lines) {
    const pair = /^([\p{Script=Han}]{2,4})比([\p{Script=Han}]{2,4})([高矮轻重])$/u.exec(line);
    if (
      !pair ||
      !names.includes(pair[1]) ||
      !names.includes(pair[2]) ||
      (field === '身高') !== /[高矮]/u.test(pair[3])
    )
      return;
    const [, a, b, dir] = pair;
    edges.push(/[高重]/u.test(dir) ? [a, b] : [b, a]);
  }
  return rankOf(edges, rank, field);
}

function relativeOrder(query: RegExpExecArray, lines: string[]) {
  const [, topic, field, rank] = query;
  const edges = [];
  const counts = lines.flatMap((line) => [
    ...line.matchAll(/([零一二两三四五六七八九十百千\d]+)[种款项组个位张份件支家本幅辆座双套]/gu),
  ]);
  if (
    !counts.some((m) => m.input.startsWith(topic, m.index + m[0].length)) ||
    counts.some((m) => integer(m[1]) !== 3)
  )
    return;
  for (const line of lines) {
    const m = comparison.exec(line);
    if (!m || metric(m[2]) !== metric(field) || !line.slice(0, m.index).includes(topic)) return;
    if (
      /[?？]|并列|同分|相同|一样|其他|另有|反过来|另一个|别的|[去今明]年|[昨今明]天|上次|原来|曾经|前天|还在|[初复决预]赛|[冬春夏秋]季|重新|作废|据说|好像|应该|据传|猜|举例|比如|例如|假如|暂时|第.{1,3}[轮届场]/u.test(
        line,
      )
    )
      return;
    const [, a, , b, direction] = m;
    if (
      [a, b].some((name) =>
        /和|及|与|的|或|我|你|他们|我们|只有|大约|肯定|说|票数|得票|分数|得分|销量|评分|比|同样|稍微|其实|仍然|更|也|还/u.test(
          name,
        ),
      )
    )
      return;
    edges.push(/[高多]/u.test(direction) ? [a, b] : [b, a]);
  }
  return rankOf(edges, integer(rank), metric(field), topic);
}

export function eventCalculation<T extends { value: string; at: number }>(text: string, rows: T[]) {
  const clean = (s: string) => s.trim().replace(/[？?]$/u, '');
  const q = clean(text);
  const count = stockQuery.exec(q),
    date = weekdayQuery.exec(q),
    rank = rankQuery.exec(q),
    roster = rosterQuery.exec(q);
  if ((!count && !date && !rank && !roster) || blocked(text)) return;
  // Both inventory statements name the container. For other relations
  // the latest pair must still be contiguous.
  const history = rows.filter((r) => clean(r.value) !== q).sort((a, b) => a.at - b.at);
  const evidence = count
    ? history.filter((r) => r.value.includes(count[1] + '里'))
    : history.slice(-2);
  if (
    evidence.length !== 2 ||
    evidence.some((r) => !Number.isSafeInteger(r.at) || blocked(r.value))
  )
    return;
  if (evidence[0].at === evidence[1].at) return;
  const [first, second] = evidence.map((r) => r.value.trim().replace(/。$/u, ''));
  const result =
    (count && remainder(count, first, second)) ??
    (date && weekday(date, first, second)) ??
    (rank && relativeOrder(rank, [first, second])) ??
    (roster && rosterOrder(roster, [first, second]));
  if (!result) return;
  const { anchors } = result;
  const includeSince = evidence[0].at;
  if (
    history.some((r) => {
      if (evidence.includes(r)) return false;
      const { value, at } = r;
      if (!Number.isSafeInteger(at) || anchors.some((k) => value.includes(k))) return true;
      if (at < includeSince) return false;
      return (
        !count ||
        at === includeSince ||
        at === evidence[1].at ||
        blocked(value) ||
        value.includes(count[2]) ||
        /其中|剩下|余下|又|少|多|还回|丢|取|拿|寄|送|吃|用掉|卖|补|放入|装入|取消|作废|更正|无效|失效|清空|有误|扔/u.test(
          value,
        )
      );
    })
  )
    return;
  return { ...result, evidence, includeSince };
}
