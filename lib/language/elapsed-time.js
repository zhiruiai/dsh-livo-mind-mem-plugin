import { slotClock } from './duration-plan.js';
// Only join endpoints of the same kind. An arrival at the station and
// the start of an activity must never turn into a journey duration.
const endpoints = [
    ['出发|发车|启程|开出|起飞', '到达|抵达|到站|到终点|到家|到目的地|到终点站|落地|降落'],
    ['开始|开场|开课|开会|开演|开工', '结束|散场|下课|散会|收工'],
];
const request = /^(?:我(?:的|坐的|乘坐的|参加的)?)?(?:[这那本][次趟场节段班])?([\p{Script=Han}]{2,24}?)(?:从([\p{Script=Han}]{2,4}?)到([\p{Script=Han}]{1,5}?))?(?:一共|总共|总计)?(?:开了|用时|花了|用了|耗时|历时|持续了?|时长是?)?(多久|多长的?时间|多少分钟|几分钟|几小时几分钟|多少个?小时|几个?小时)$/u;
const ambiguous = /停运|撤销|作废|有误|搞错|说错|记错|错了|实际|暂停|延后|调整|提早|改|换|没|不|未|或|暂|取消|另|约|将|据说|提前|延迟|推迟|原定|准备|预计|打算|计划|明天|前天|前晚|[上下]周|时区|当地时间|跨时区|举例|比如|例如/u;
const moment = /(?:凌晨|早上|上午|中午|下午|晚上)?(?:\d{1,2}:\d{2}|[零一二两三四五六七八九十\d]{1,3}[点时](?:(?:[零一二两三四五六七八九十\d]{1,3}分)|半|[一三]刻)?)/gu;
const matches = (word, choices) => choices.split('|').includes(word);
// Time can live in an adjacent clause (for example on a receipt). Join
// only when both records bind the action to the object from the question.
const pairs = [
    [
        /(?:连续)?(?:运行|运转|开机|开启|开着)了?$/u,
        /启动|开机|开启|打开|开了/u,
        /关机|关闭|关掉|关了|停机|停止/u,
    ],
    [
        /(?:寄存|存放|保管)了?$/u,
        /寄存(?!处|柜|单)|存入|存进|放进|存好|存了/u,
        /取回|取出|取走|拿回|拿出|领回/u,
    ],
];
function binding(m) {
    const site = /^(今天)?在([\p{Script=Han}]{2,8})寄存([\p{Script=Han}]{2,8})(?:一共|总共)存了$/u.exec(m[1]);
    if (site) {
        const [, today, place, item] = site;
        if (!/[他你她们和与或哪谁的]/u.test(place + item))
            return { item, place, today: Boolean(today), open: pairs[1][1], close: pairs[1][2] };
    }
    for (const [ask, open, close] of pairs) {
        if (m[2] ? !open.test(m[2]) || !close.test(m[3]) : !ask.test(m[1]))
            continue;
        const item = m[1]
            .replace(ask, '')
            .replace(/^(?:今天|这次)?(?:我)?(?:把)?/u, '')
            .replace(/(?:一共|总共|连续)$/u, '');
        if (/^[\p{Script=Han}]{2,10}$/u.test(item) && !/[他你她们和与或哪谁的]/u.test(item))
            return { item, open, close, today: m[1].startsWith('今天') };
    }
}
// Collapse only explicit observations of a clock. Never move a timestamp
// from an intervening action back to the event before it.
const reading = /(?:的时候|时),?(?:我?(?:特意)?看了?(?:一?眼|下)?(?:手机|时间|手表|表|钟),?)?(?:(?:墙上的)?(?:手机|手表|钟)上?(?:显示的?)?)?(?:已经|正好)?是?((?:次日|第二天|翌日)?@)了?$/u;
function clockRecord(record) {
    const line = record
        .normalize('NFKC')
        .replace(/ +/gu, '')
        .replace(/([昨今])晚(?=[零一二两三四五六七八九十\d])/u, '$1天晚上')
        .replace(/([昨今])早(?=[零一二两三四五六七八九十\d])/u, '$1天早上');
    if (ambiguous.test(line) ||
        /同事|朋友|家人|别人|室友|同学|中途|休息|中断|第三天|[;。@]/u.test(line))
        return;
    const times = line.match(moment);
    if (times?.length !== 1)
        return;
    const time = slotClock(times[0]);
    if (time === undefined)
        return;
    const marked = line.replace(times[0], '@').replace(/@整$/u, '@').replace(reading, '$1');
    return { time, marked };
}
export function declaresTimedAction(line) {
    const clock = clockRecord(line);
    if (!clock || !/^我[\p{Script=Han}]{3,16}@$/u.test(clock.marked))
        return false;
    const verb = clock.marked.slice(1);
    return pairs.some(([, open, close]) => verb.search(open) === 0 || verb.search(close) === 0);
}
function boundTime(record, spec) {
    const stamp = clockRecord(record);
    if (!stamp || /[他她你]|月|星期|周[一二三四五六日]/u.test(record))
        return;
    const { marked: line, time } = stamp;
    const { item, open, close, place, today } = spec;
    if ((place && !line.includes(place + '的寄存')) || (today && !line.includes('今天')))
        return;
    const starts = open.test(line), ends = close.test(line);
    if (starts === ends || line.split(item).length !== 2)
        return;
    const parts = line.split(',');
    const action = starts ? open : close;
    if (line.split(action).length !== 2)
        return;
    const clock = parts.findIndex((p) => p.includes('@'));
    const i = parts.findIndex((p) => p.includes(item) && action.test(p));
    if (i < 0 || parts.length > 3 || Math.abs(i - clock) > 1)
        return;
    if (clock !== i &&
        !/^(?:昨[天日]|今[天日]|次日|第二天|翌日)?(?:(?:凭条|小票|手表|手机)显示)?@$/u.test(parts[clock]))
        return;
    const clause = parts[i];
    const [before, after] = clause.split(item);
    if (/之后|之前|然后|后来|左右|过了|才去/u.test(clause))
        return;
    // A leading time cannot be borrowed from another verb in the same clause.
    if (before.includes('@') &&
        !/^(?:我|把|才|就|刚|在|于|被|已经)*$/u.test(before.split('@')[1].split(action)[0]))
        return;
    // A bare noun must not silently absorb an owner or room qualifier.
    const [prefix, adjacent] = before.split(action);
    const context = /^(?:上面记着)?(?:我|把|在|于|才|刚|就|已经|@|[今昨][天日]|次日|第二天|翌日)*?(?:[在从]([\p{Script=Han}]{1,12}))?$/u.exec(prefix);
    if (!context || (context[1] && adjacent === undefined))
        return;
    if (adjacent !== undefined
        ? !/^(?:了|好|过)?$/u.test(adjacent) ||
            !/^(?:(?:的时间是)?(?:次日|第二天|翌日)?@)?$/u.test(after)
        : !/^(?:在|于|是|才|刚|就|已经|@|了|被|我|把)*$/u.test(after.split(action)[0]) ||
            !/^(?:了|好)?(?:柜子|柜中|柜里)?(?:次日|第二天|翌日)?@?$/u.test(after.split(action)[1]))
        return;
    const days = [/昨[天晚夜日]/u, /今[天晚早日]/u, /次日|第二天|翌日/u].map((re) => re.test(line));
    if (days.filter(Boolean).length > 1)
        return;
    return { time, starts, day: days.indexOf(true), location: context[1] };
}
function boundInterval(spec, lines) {
    const [a, b] = lines.map((line) => boundTime(line, spec));
    if (!a || !b || a.starts === b.starts)
        return;
    if (a.location && b.location && a.location !== b.location)
        return;
    const [start, end] = a.starts ? [a, b] : [b, a];
    const overnight = end.day === 2 || (start.day === 0 && end.day === 1);
    if (start.day === 2 || (!overnight && start.day !== end.day))
        return;
    return { from: start.time, to: end.time + (overnight ? 1440 : 0), event: spec.item };
}
export function asksElapsed(q) {
    const m = request.exec(q);
    return (Boolean(m && binding(m)) ||
        Boolean(m?.[2] &&
            endpoints.some(([begin, end]) => matches(m[2], begin) && (matches(m[3], end) || matches('到' + m[3], end)))));
}
function endpoint(text, event) {
    const stamp = clockRecord(text);
    if (!stamp || /[昨今][天晚早夜]/u.test(text))
        return;
    const { time, marked } = stamp;
    const [sentence, ...notes] = marked.replace(/^((?:次日|第二天|翌日)?@),/u, '$1').split(',');
    if (!sentence.includes('@') ||
        notes.some((n) => /到达|出发|开车|晚点|变动|次日|第二天|翌日/u.test(n)))
        return;
    const head = /^(?:我(?:的|坐的|乘坐的|参加的)?)?(?:[这那本][次趟场节段班])?/u;
    const prefix = /^(?:次日|第二天|翌日)?@/u.exec(sentence)?.[0] ?? '';
    let body = sentence.slice(prefix.length).replace(head, '');
    if (body === '开始' + event + '@')
        body = event + '开始@';
    const completed = /^([\p{Script=Han}]{1,3})完([\p{Script=Han}]{1,8})@$/u.exec(body);
    if (completed && completed[1] + completed[2] === event)
        body = event + '结束@';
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
function strictInterval(m, lines) {
    const [, event, from, to] = m;
    const [a, b] = lines.map((line) => endpoint(line, event));
    if (!a || !b || a.kind !== b.kind || a.start === b.start)
        return;
    const [start, end] = a.start ? [a, b] : [b, a];
    if (from && (from !== start.action || (to !== end.action && '到' + to !== end.action)))
        return;
    return { from: start.time, to: end.time, event };
}
export function elapsedPlan(q, lines) {
    const m = request.exec(q);
    if (!m || ambiguous.test(q))
        return;
    const unit = m[4];
    const spec = binding(m);
    const interval = spec ? boundInterval(spec, lines) : strictInterval(m, lines);
    if (!interval)
        return;
    const { from, to, event } = interval;
    const minutes = to - from;
    if (minutes <= 0)
        return;
    const hours = Math.floor(minutes / 60), rest = minutes % 60;
    const answer = !hours || (unit.endsWith('分钟') && !unit.includes('小时'))
        ? minutes + '分钟'
        : hours + '小时' + (rest ? rest + '分钟' : '');
    return {
        answer,
        calculation: (to >= 1440 ? '次日' : '') +
            wallTime(to % 1440) +
            ' − ' +
            wallTime(from) +
            ' = ' +
            minutes +
            '分钟',
        anchors: [event],
    };
}
