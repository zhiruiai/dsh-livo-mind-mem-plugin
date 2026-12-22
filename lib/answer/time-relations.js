import { premiseGuard } from '../language/boundaries.js';
import { durationPlan, slotClock, fitsPeriod, lengthOf } from '../language/duration-plan.js';
import { eventDay, normalizeWeekdays } from '../language/event-day.js';
import { exact, numeral, positiveInteger } from '../language/exact-number.js';
import { wallTime } from '../language/elapsed-time.js';
const blocked = premiseGuard(100, /[?？\r\n未没改约或若]|不(?!停$)|大概|估计|预计|临时|可能|如果|取消|停运|作废|左右|延迟|暂停|假设|据说|听说|上次|提前|时区|另|撤销/u);
function overlap(q, [a, b]) {
    if ([q, a, b].some((s) => s.includes('白天')) &&
        ([a, b].some((s) => !/(?:早上|上午|中午|下午)/u.test(s)) || /凌晨|傍晚|晚上/u.test(a + b)))
        return;
    const clean = (s) => s
        .replace(/(?<=今天|周[一二三四五六日])白天/u, '')
        .replace(/视频聊天|(?<=能|可以)[打接]视频电话$/u, '视频通话');
    // Use the same two-person, same-day checks as ordinary availability requests.
    const request = clean(q)
        .replace(/(?:空闲时间|空档)的?(?:交集|重叠时间)/u, '共同有空')
        .replace(/都?(?:能|可以)(?:连着|连续)(\p{Script=Han}{2,6}?)(?:的时间)?,?(?:最长|最多)有?/u, '能一起$1');
    const plan = durationPlan(request, [clean(a), clean(b)]);
    if (!plan || !('op' in plan) || plan.op !== 'overlap')
        return;
    const { left: end, right: start } = plan;
    return `max(0, ${wallTime(end)} − ${wallTime(start)}) = ${Math.max(0, end - start)}分钟`;
}
const ordinal = new RegExp('第' + numeral + '([班趟次])', 'u');
const period = /凌晨|上午|早上|中午|下午|傍晚|晚上/gu;
function sequence([question, base, rule], nth) {
    const request = question
        .replace(nth[0], '#')
        .replace(/是?(?:几点(?:几分)?|何时|什么时候)(?:出发|发车)?$/u, '');
    if (nth[2] === '次') {
        const active = /^(\p{Script=Han}{2,12})#(\p{Script=Han}{1,6})$/u.exec(request);
        if (!active)
            return;
        const [, item, action] = active;
        const first = exact(item + '(?:首次|第[一1]次)' + action + '(?:时间)?[是在为]?(.{2,14})').exec(base);
        const every = exact(item + '每隔?(.{2,12}?)就?' + action + '一次').exec(rule);
        if (first && every)
            return [first[1], every[1]];
        return;
    }
    const place = /^(?:从|由)?(\p{Script=Han}{1,6}?(?:门|站|口|码头))/u.exec(request)?.[1];
    const stop = place && new RegExp('(?:从|由)?' + place + '(?:发出|开出)?的?', 'u');
    if (stop && ![base, rule].every((s) => stop.test(s)))
        return;
    const service = (s) => (stop ? s.replace(stop, '') : s);
    const vehicle = service(request).replace('#', '');
    const first = /^(\p{Script=Han}{2,12}?)(?:首|头|第一)([班趟])[车船]?,?(?:发车时间)?是?(.{2,14}?)(?:出发|发车|开出)?$/u.exec(service(base));
    const every = /^(\p{Script=Han}{2,12}?)(?:班次很?(?:规律|固定))?,?每隔?(.{2,12}?)就?发?一([班趟])(?:,中间不停)?$/u.exec(service(rule));
    if (!first || !every || nth[2] !== first[2] || nth[2] !== every[3] || vehicle !== first[1])
        return;
    // Allow the local service name only within the same named departure stop.
    if (vehicle !== every[1] && !(stop && vehicle.replace(/^(?:园区|景区|校内)/u, '') === every[1]))
        return;
    return [first[3], every[2]];
}
function recurring(q, quotes) {
    const nth = ordinal.exec(q);
    if (!nth || !/几点|何时|什么时候/u.test(q))
        return;
    const n = positiveInteger(nth[1]);
    if (n < 2)
        return;
    const [start, step] = quotes[0].includes('每') ? quotes.toReversed() : quotes;
    const all = [q, start, step];
    const days = all.map((s) => s.match(eventDay) ?? []);
    if (days.some((d) => d.length > 1 || d[0] !== days[0][0] || /[早晚末]$/u.test(d[0] ?? '')))
        return;
    const hours = all.map((s) => s.match(period) ?? []);
    if (hours.some((h) => h.length > 1))
        return;
    const labels = all.map((s) => s
        .replace(eventDay, '')
        .replace(period, '')
        .replace(/^(?:按|照)的?运行安排,/u, ''));
    const operands = sequence(labels, nth);
    if (!operands)
        return;
    const [clock, span] = operands;
    const t = slotClock(clock) ?? slotClock((hours[1][0] ?? '') + clock), minutes = lengthOf(span);
    if (t === undefined || !minutes)
        return;
    const answer = t + (n - 1) * minutes;
    const fits = (i, m) => fitsPeriod(hours[i][0], Math.floor(m / 60));
    // A period can qualify the ordinal. The third departure of the afternoon
    // need not be the third departure of the day.
    if (answer >= 1440 ||
        !fits(0, t) ||
        !fits(0, answer) ||
        !fits(1, t) ||
        !fits(2, t) ||
        !fits(2, answer))
        return;
    return `${wallTime(t)} + (${n} − 1) × ${minutes}分钟 = ${wallTime(answer)}`;
}
export function timeRelations(q, quotes) {
    if (quotes.length !== 2 || !/[第和与跟]/u.test(q))
        return;
    const [question, ...lines] = [q.trim().replace(/[?？]$/u, ''), ...quotes].map((s) => normalizeWeekdays(s.trim()).replace(/。$/u, ''));
    if ([question, ...lines].some(blocked))
        return;
    return ordinal.test(question) ? recurring(question, lines) : overlap(question, lines);
}
