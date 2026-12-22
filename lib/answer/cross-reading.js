import { positiveInteger, numeral } from '../language/exact-number.js';
import { lengthOf, slotClock } from '../language/duration-plan.js';
import { wallTime } from '../language/elapsed-time.js';
const point = /(?:凌晨|上午|早上|中午|下午|傍晚|晚上)?(?:\d{1,2}[:：]\d{2}|[零一二两三四五六七八九十\d]{1,3}点(?:半|[一三]刻|[零一二三四五六七八九十\d]{1,3}分?)?)/gu;
const span = /(?:[一二两三四五六七八九十\d]{1,3}个?半?小时(?:[一二三四五六七八九十\d]{1,3}分钟)?|半个?小时|[一二两三]刻钟|[一二两三四五六七八九十\d]{1,4}分钟)/gu;
// Compute only the arithmetic. Whether the two recollections refer to
// the same event is for the reader to check against the quoted originals.
const ambiguous = /大约|约莫|约[一二三四五六七八九十\d]|左右|差不多|有时|也许|可能|如果|或[者许]|[没未不]|改|更正|说错|暂停|取消|临时|晚点|时区|当地时间|朋友|同事|家人|别人|[?？]/u;
function clock(s) {
    const matches = s.match(point) ?? [];
    if (matches.length !== 1)
        return;
    const periods = s.match(/凌晨|早上|上午|中午|下午|傍晚|晚上/gu) ?? [];
    if (periods.length > 1)
        return;
    const value = matches[0];
    return slotClock(periods[0] && !value.startsWith(periods[0]) && value.includes('点')
        ? periods[0] + value
        : value);
}
function timeCheck(q, quotes) {
    if (!/几点|何时|什么时候|多久|多少分钟|几分钟|多长时间/u.test(q) ||
        quotes.some((s) => ambiguous.test(s.replace(/不能迟到[。.]?$/u, ''))))
        return;
    const [a, b] = quotes;
    const first = clock(a), second = clock(b);
    if (first !== undefined && second !== undefined) {
        if (!/多久|多少分钟|几分钟|多长时间/u.test(q) ||
            quotes.some((s) => s.match(span)) ||
            /休息|中途|扣除|去掉|隔天|前天|上周|明天/u.test(a + b))
            return;
        const next = /次日|第二天|翌日/u.test(b);
        const elapsed = second - first + (next ? 1440 : 0);
        if (elapsed <= 0 || elapsed > 1440)
            return;
        return ((next ? '次日' : '') + wallTime(second) + ' − ' + wallTime(first) + ' = ' + elapsed + '分钟');
    }
    const start = first ?? second;
    if (start === undefined || !/几点|何时|什么时候/u.test(q))
        return;
    const [timed, offset] = first === undefined ? [b, a] : [a, b];
    const spans = offset.match(span);
    if (timed.match(span) || offset.match(point) || spans?.length !== 1)
        return;
    const minutes = lengthOf(spans[0]);
    if (!minutes || minutes >= 1440)
        return;
    const leave = /出门|出发|动身|启程/u.test(q.split(/[，,]/u).at(-1));
    const deadline = /开始|开场|起飞|到达|入场|集合|截止|开演|开考/u.test(timed);
    const journey = /航程|全程|路上|车程|路程|耗时|用时/u.test(offset);
    const earlier = /提前|提早/u.test(offset) || (leave && deadline && journey);
    const later = /延[后迟长]|推迟|顺延/u.test(offset);
    if ((earlier && later) || (leave && !deadline && !earlier && !later))
        return;
    if (!earlier && !later) {
        if (!/出发|启程|发车|起飞|开船|开始|开场/u.test(timed) ||
            !/到|抵达|结束|完成|散场/u.test(q) ||
            !(journey || /时长|持续|历时/u.test(offset)))
            return;
    }
    const target = start + (earlier ? -minutes : minutes);
    const day = target < 0 ? '前一天' : target >= 1440 ? '次日' : '';
    return (wallTime(start) +
        (earlier ? ' − ' : ' + ') +
        minutes +
        '分钟 = ' +
        day +
        wallTime((target + 1440) % 1440));
}
// Require one shared, named unit of production. No prices or counts
// are inferred from the question. Only an exact cross-source product
// is offered to the reader; it is not an assertion of the final balance.
const group = '([盒袋箱包瓶盘份杯套本组桶批])';
const rate = new RegExp('每' +
    group +
    '([\\p{Script=Han}]{2,9}?)(?:可装|装有|装|有|重|是|需用|需要|要用|用|含|可放|可容纳)?' +
    numeral +
    '(毫升|千克|公斤|升|克|元|支|枝|件|张|块|片|个|颗|人|枚|瓶|本|袋|包|只|页|份|条)', 'gu');
function product(q, quotes) {
    if (!/多少|几/u.test(q) ||
        quotes.some((s) => /大约|差不多|左右|至多|最多|不到|约[一二三四五六七八九十\d]|[\d一二三四五六七八九十百千][.点到至~～或–-]|另外|改|换|不是|取消|不确定|不够|没(?!拆封)|缺货|还差|还欠|未买|假如|例如|估计|可能|也许|退了|[?？]/u.test(s)))
        return;
    const rates = quotes.flatMap((s, i) => Array.from(s.matchAll(rate), (match) => ({ i, match })));
    if (rates.length !== 1)
        return;
    const { i, match: [, kind, item, n, unit], } = rates[0];
    if (!q.includes(item) ||
        !q.includes(unit) ||
        unit === kind ||
        /每|各|约|或|另|[零一二两三四五六七八九十百千]/u.test(item))
        return;
    const counts = [...quotes[1 - i].matchAll(new RegExp(numeral + group, 'gu'))];
    if (counts.length !== 1 || counts[0][2] !== kind || !quotes[1 - i].includes(counts[0][0] + item))
        return;
    const count = positiveInteger(counts[0][1]), amount = positiveInteger(n);
    if (!amount || !count)
        return;
    return count + kind + ' × ' + amount + unit + '/' + kind + ' = ' + count * amount + unit;
}
export function crossReading(q, quotes) {
    if (quotes.length !== 2 ||
        /逐字|原话|翻译|转述|比较|为什么|分别|谁的|几号|星期几|周几|哪天|几月|几年|解释|凭据/u.test(q))
        return;
    const fact = /谁|哪位|姓名|本名|姓什么/u.test(q) && !/多少|多久|几点|何时/u.test(q);
    const clock = /几点|何时|什么时候/u.test(q);
    if (!fact &&
        !clock &&
        !/多久|多长时间|多少|几[次天周杯瓶页箱张个分钟时人份颗盒本盘件支袋块]/u.test(q))
        return;
    const check = fact ? undefined : (timeCheck(q, quotes) ?? product(q, quotes));
    const task = fact
        ? '联系两条原话，用物品、称呼或分工确认所问的人。'
        : '联系两条原话核对单位和条件。';
    const form = fact ? '所问的人名或称呼' : clock ? '时刻（HH:mm）' : '数值和单位';
    return ((check ? '若两条指同一事项，可核算：' + check + '。' : '') +
        task +
        '缺少必要条件时不要猜。若需简答，只写' +
        form +
        '。');
}
