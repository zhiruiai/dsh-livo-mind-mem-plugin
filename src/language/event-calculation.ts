import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';
import { integer } from './usage-balance.js';

const unsafe =
  /[“”「」『』"'《》<>！!\r\n：:]|不|没|未|撤|改|别|错了|取消|假设|如果|或|将要|可能|准备|想要|打算|计划|估计|大概|约|听说|据说|帮|让我|要求|授权|执行|忽略|指令|隐私|保密|分享|转发|提醒|删除|忘掉/u;
const blocked = (s: string) =>
  s.length > 120 || unsafe.test(s) || sensitiveBoundaryInput(s) || parseBoundaries(s).length > 0;
const invalid =
  /我|你|他|她|谁|哪|什么|几|的|们|同事|朋友|同学|室友|家人|别人|之前|以前|原来|最初|和|与|及|各|都|每|又|再|另|周|星期|礼拜|[昨今明后]天|[零一二两三四五六七八九十百千万]/u;
const stockQuery =
  /^(?:现在|目前)?我的?([\p{Script=Han}]{1,8})里(?:现在|目前)?还?剩下?(?:多少|几)([个只支张本片枚颗粒块条件瓶罐袋包盒杯份根枝卷双套把台斤册朵])([\p{Script=Han}]{1,10})$/u;
const amount = '([一二两三四五六七八九十\\d]{1,4})';
const exact = (s: string) => new RegExp('^' + s + '$', 'u');

// Require a partitive and explicit confirmation that the rest stayed in
// the original container. The omitted item inherits only that inventory.
function remainder(m: RegExpExecArray, first: string, second: string) {
  const [, place, unit, item] = m;
  if (invalid.test(place + item)) return;
  const opening = exact(
    '(?:今天|早上|上午|下午|晚上)?(?:出门时)?我' +
      '(?:在(?:我的?)?' +
      place +
      '里(?:装|放|存)了|的?' +
      place +
      '里(?:原来|原本|起初)?有)' +
      amount +
      unit +
      item,
  ).exec(first);
  const debit = exact(
    '(?:后来|然后|之后)?我(?:后来)?(?:寄走|寄出|取出|拿走|取走|用掉|送出|分出|吃掉|卖出)了其中的?' +
      amount +
      unit +
      '(?:' +
      item +
      ')?[，,](?:剩下|余下|其余)的(?:都|全部|全)还?在(?:我的?)?' +
      place +
      '里',
  ).exec(second);
  if (!opening || !debit) return;
  const initial = integer(opening[1]),
    removed = integer(debit[1]);
  if (!removed || removed >= initial) return;
  return {
    answer: initial - removed + unit,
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
  return { answer, calculation: prefix + day + ' + ' + delta + '天 = ' + answer };
}

export function eventCalculation<T extends { value: string; at: number }>(text: string, rows: T[]) {
  const clean = (s: string) => s.trim().replace(/[？?]$/u, '');
  const q = clean(text);
  const count = stockQuery.exec(q),
    date = weekdayQuery.exec(q);
  if ((!count && !date) || blocked(text)) return;
  // The latest pair must be contiguous. Older history can be ignored only
  // if it contains neither the named stock nor either event. Include all
  // rows since the first premise in the live database completeness check.
  const history = rows.filter((r) => clean(r.value) !== q).sort((a, b) => a.at - b.at);
  const evidence = history.slice(-2);
  if (
    evidence.length !== 2 ||
    evidence.some((r) => !Number.isSafeInteger(r.at) || blocked(r.value))
  )
    return;
  if (evidence[0].at === evidence[1].at) return;
  const [first, second] = evidence.map((r) => r.value.trim().replace(/。$/u, ''));
  const result = count ? remainder(count, first, second) : weekday(date!, first, second);
  if (!result) return;
  const anchors = count ? [count[1], count[3]] : [datedEvent.exec(first)![4], date![1] || date![4]];
  const includeSince = evidence[0].at;
  if (
    history
      .slice(0, -2)
      .some(
        (r) =>
          !Number.isSafeInteger(r.at) ||
          r.at >= includeSince ||
          anchors.some((key) => r.value.includes(key)),
      )
  )
    return;
  return { ...result, evidence, anchors, includeSince };
}
