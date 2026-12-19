import { slotClock } from './duration-plan.js';
// Only join endpoints of the same kind. An arrival at the station and
// the start of an activity must never turn into a journey duration.
const endpoints = [
    ['出发|发车|启程|开出|起飞', '到达|抵达|到站|到终点|到家|到目的地|到终点站|落地|降落'],
    ['开始|开场|开课|开会|开演|开工', '结束|散场|下课|散会|收工'],
];
const request = /^(?:我(?:的|坐的|乘坐的|参加的)?)?(?:[这那本][次趟场节段班])?([\p{Script=Han}]{2,12}?)(?:从([\p{Script=Han}]{2,4}?)到([\p{Script=Han}]{1,5}?))?(?:一共|总共|总计)?(?:用时|花了|用了|耗时|历时|持续了?|时长是?)?(多久|多长的?时间|多少分钟|几分钟|几小时几分钟|多少个?小时|几个?小时)$/u;
const ambiguous = /停运|撤销|作废|有误|搞错|说错|记错|错了|实际|暂停|延后|调整|提早|改|换|没|不|未|或|暂|取消|另|约|将|据说|提前|延迟|推迟|原定|准备|预计|打算|计划|昨天|今天|明天|昨晚|今晚|[上下]周|时区|当地时间|跨时区|举例|比如|例如/u;
const moment = /(?:凌晨|早上|上午|中午|下午|晚上)?(?:\d{1,2}:\d{2}|[零一二两三四五六七八九十\d]{1,3}[点时](?:(?:[零一二两三四五六七八九十\d]{1,3}分)|半|[一三]刻)?)/gu;
const matches = (word, choices) => choices.split('|').includes(word);
export function asksElapsed(q) {
    const m = request.exec(q);
    return Boolean(m?.[2] &&
        endpoints.some(([begin, end]) => matches(m[2], begin) && (matches(m[3], end) || matches('到' + m[3], end))));
}
function endpoint(text, event) {
    const line = text.normalize('NFKC').replace(/(\d) *(?=[点时])/gu, '$1');
    if (ambiguous.test(line) || line.includes('@'))
        return;
    const times = line.match(moment);
    if (times?.length !== 1)
        return;
    const time = slotClock(times[0]);
    if (time === undefined)
        return;
    // Mark the sole clock only after validating it. A leading time clause
    // belongs to the next clause, not to a later sentence with the same noun.
    const [sentence, ...notes] = line
        .replace(times[0], '@')
        .replace(/^((?:次日|第二天|翌日)?@),/u, '$1')
        .split(',');
    if (!sentence.includes('@') ||
        notes.some((n) => /到达|出发|开车|晚点|变动|次日|第二天|翌日/u.test(n)))
        return;
    const head = /^(?:我(?:的|坐的|乘坐的|参加的)?)?(?:[这那本][次趟场节段班])?/u;
    const prefix = /^(?:次日|第二天|翌日)?@/u.exec(sentence)?.[0] ?? '';
    const body = sentence.slice(prefix.length).replace(head, '');
    if (!body.startsWith(event))
        return;
    const rest = prefix + body.slice(event.length).trim();
    const day = /次日|第二天|翌日/u;
    const action = rest
        .replace(day, '')
        .replace(/^(?:的)?(?:是|于|在)?\s*@\s*/u, '')
        .replace(/(?:的?时间)?(?:是|为|于|在)?\s*@$/u, '')
        .replace(/^的|了|的$/gu, '')
        .replace(/^(?:抵达|到达)(?=终点|目的地)/u, '到');
    for (const [kind, [start, end]] of endpoints.entries()) {
        if (matches(action, start) && !day.test(rest))
            return { time, kind, action, start: true };
        if (matches(action, end))
            return { time: time + (day.test(rest) ? 1440 : 0), kind, action, start: false };
    }
}
export const wallTime = (n) => [Math.floor(n / 60), n % 60].map((x) => String(x).padStart(2, '0')).join(':');
export function elapsedPlan(q, lines) {
    const m = request.exec(q);
    if (!m || ambiguous.test(q))
        return;
    const [, event, from, to, unit] = m;
    const [a, b] = lines.map((line) => endpoint(line, event));
    if (!a || !b || a.kind !== b.kind || a.start === b.start)
        return;
    const [start, end] = a.start ? [a, b] : [b, a];
    if (from && (from !== start.action || (to !== end.action && '到' + to !== end.action)))
        return;
    const minutes = end.time - start.time;
    if (minutes <= 0)
        return;
    const hours = Math.floor(minutes / 60), rest = minutes % 60;
    const answer = !hours || (unit.endsWith('分钟') && !unit.includes('小时'))
        ? minutes + '分钟'
        : hours + '小时' + (rest ? rest + '分钟' : '');
    return {
        answer,
        calculation: (end.time >= 1440 ? '次日' : '') +
            wallTime(end.time % 1440) +
            ' − ' +
            wallTime(start.time) +
            ' = ' +
            minutes +
            '分钟',
        anchors: [event],
    };
}
