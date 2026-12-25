import { premiseGuard } from '../language/boundaries.js';
import { durationPlan, slotClock, fitsPeriod, lengthOf } from '../language/duration-plan.js';
import { eventDay, normalizeWeekdays } from '../language/event-day.js';
import { exact, matchRow, numeral, positiveInteger } from '../language/exact-number.js';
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
// Identify the three independent operands in the visible archive before
// ranking. A second rate for the same journey or run makes it ambiguous.
export function projectedTime(q, sources) {
    if (q.length > 120 ||
        !/匀速|原路返回/u.test(q) ||
        /假如|如果|大约|休息|停留|估计|分别|能否|扣除|除了|含|中途|不|可能/u.test(q))
        return;
    const journey = /^(?:我?从)(\p{Script=Han}{1,12}?)(?:去|到)(\p{Script=Han}{2,8}?)再?原路返回[，,](\p{Script=Han}{2})(?:那一程|时)?比(\p{Script=Han}{2})(?:那一程|时)?多(?:花|用)(?:多少|几)分钟[？?]?$/u.exec(q);
    const goal = /^(?:这回|这次|本次)给?(\p{Script=Han}{2,12})[，,][^，,。？]{0,15}匀速\p{Script=Han}{0,6}[，,]?几点(?:几分)?(?:能|可以)?达到(?:我设的)?(上限|目标)[？?]?$/u.exec(q);
    if (!journey && !goal)
        return;
    const topic = journey?.[2] ?? goal[1];
    const lines = sources.filter((s) => {
        if (journey)
            return (s.includes(topic) &&
                /单程|往返|每小时|公里|千米|时速|作废|更正|撤回|取消|中途|停留|休息|暂停/u.test(s));
        return (s.replaceAll('的', '').includes(topic.replaceAll('的', '')) &&
            (!/^(?:平时|通常|一般)/u.test(s) || /变速|开始|改|撤回|取消|暂停|作废|更正/u.test(s)));
    });
    if (lines.length !== 3 ||
        lines.some((s) => blocked(s) ||
            /变速|后来|最多|至少|中途|同事|朋友|[他她]|另外|取消|作废|更正|撤回|停顿|休息|[+~±-]/u.test(s)))
        return;
    const rows = lines.map((s) => s.normalize('NFKC').replace(/。$/u, ''));
    const find = matchRow(rows);
    if (journey) {
        const [, from, , left, right] = journey;
        if (!/^(?:逆流顺流|顺流逆流|去程返程|返程去程|上坡下坡|下坡上坡|顺风逆风|逆风顺风)$/u.test(left + right))
            return;
        const km = '(\\d{1,4}(?:\\.\\d{1,2})?)(?:公里|千米)';
        const trip = find('我?从(\\p{Script=Han}{1,10}?)(?:沿\\p{Script=Han}{1,4}?)?(?:划|走|跑|骑|开)?[去到]' +
            topic +
            ',?单程(?:距离|路程)?[是为]?' +
            km);
        if (!trip || !from.startsWith(trip[1]))
            return;
        const origin = trip[1], vehicle = from.slice(origin.length);
        if (vehicle && !/^(?:划|骑|驾驶|乘坐|开)\p{Script=Han}{1,5}$/u.test(vehicle))
            return;
        const route = vehicle
            ? vehicle + '往返(?:' + origin + '和)?' + topic
            : '(?:' + origin + '往返' + topic + '|往返' + origin + '和' + topic + ')';
        // One leg may omit the origin only when the other names the complete route.
        if (vehicle && !rows.some((s) => s.includes('往返' + origin + '和' + topic)))
            return;
        const speed = (dir) => find('我?' +
            route +
            '(?:时|那次|这次)?,?' +
            dir +
            '(?:的|时)?(?:平均)?(?:速度)?是?每小时(?:行驶|骑|跑|走|划)?' +
            km)?.[1];
        const [d, a, b] = [trip[2], speed(left), speed(right)].map(Number);
        if (!(d > 0 && b > a && a > 0))
            return;
        const minutes = (v) => (Math.round(d * 100) * 60) / Math.round(v * 100);
        const delta = minutes(a) - minutes(b);
        if (Number.isInteger(delta))
            return {
                lines,
                equation: '(' + d + ' ÷ ' + a + ' − ' + d + ' ÷ ' + b + ') × 60 = ' + delta + '分钟',
            };
        return;
    }
    // Split off the full subject before extracting a clock. A loose prefix
    // could absorb a device qualifier or the period in “傍晚06:00”.
    const name = topic.replaceAll('的', '');
    if (!name || name.length < 2)
        return;
    const startOfRun = new RegExp('^我?(?:这次|这回|本次)我?(?:实?测了?|给|为)?' + name, 'u');
    const parts = rows.map((s) => s.replaceAll('的', ''));
    if (!parts.every((s) => startOfRun.test(s)))
        return;
    const field = matchRow(parts.map((s) => s.replace(startOfRun, '')));
    const begin = field('从?((?:凌晨|早上|上午|中午|下午|傍晚|晚上)?\\d{1,2}(?:点(?:\\d{1,2}分)?|:\\d{2}))开始,?(?:当时|初始)?(?:电量|进度)?[是为]?(\\d{1,2})%');
    const end = field('(?:,?我?把自动断电)?' + goal[2] + '(?:设在|设为|是|为)?(?:电量|进度)?(?:达到)?(\\d{1,3})%时?');
    const pace = field('(?:速度|速率)?,?(?:平均)?每(\\d{1,3})分钟(?:涨|增加|上升|提高)(\\d{1,2})个百分点');
    if (!begin || !end || !pace)
        return;
    const start = slotClock(begin[1]);
    const [base, target, step, gain] = [begin[2], end[1], pace[1], pace[2]].map(Number);
    const duration = ((target - base) * step) / gain;
    if (start == null ||
        target > 100 ||
        !(duration > 0) ||
        !Number.isInteger(duration) ||
        start + duration >= 1440)
        return;
    return {
        lines,
        equation: `${wallTime(start)} + (${target} − ${base}) ÷ ${gain} × ${step}分钟 = ${wallTime(start + duration)}`,
    };
}
export function timeRelations(q, quotes) {
    if (quotes.length !== 2 || !/[第和与跟]/u.test(q))
        return;
    const [question, ...lines] = [q.trim().replace(/[?？]$/u, ''), ...quotes].map((s) => normalizeWeekdays(s.trim()).replace(/。$/u, ''));
    if ([question, ...lines].some(blocked))
        return;
    return ordinal.test(question) ? recurring(question, lines) : overlap(question, lines);
}
