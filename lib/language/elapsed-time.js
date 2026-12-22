import { fitsPeriod, lengthOf, slotClock } from './duration-plan.js';
import { exact } from './exact-number.js';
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
const endMatches = (word, choices) => matches(word, choices) || matches('到' + word, choices);
const receipt = /^(?:昨[天日]|今[天日]|次日|第二天|翌日)?(?:(?:凭条|小票|手表|手机)显示)?@$/u;
const lead = /^(?:上面记着)?(?:我|把|在|于|才|刚|就|已经|@|[今昨][天日]|次日|第二天|翌日)*?(?:[在从]([\p{Script=Han}]{1,12}))?$/u;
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
function binding([, label, from, to]) {
    const site = /^(今天)?在([\p{Script=Han}]{2,8})寄存([\p{Script=Han}]{2,8})(?:一共|总共)存了$/u.exec(label);
    if (site) {
        const [, today, place, item] = site;
        if (!/[他你她们和与或哪谁的]/u.test(place + item))
            return { item, place, today: Boolean(today), open: pairs[1][1], close: pairs[1][2] };
    }
    for (const [ask, open, close] of pairs) {
        if (from ? !open.test(from) || !close.test(to) : !ask.test(label))
            continue;
        const item = label
            .replace(ask, '')
            .replace(/^(?:今天|这次)?(?:我)?(?:把)?/u, '')
            .replace(/(?:一共|总共|连续)$/u, '');
        if (/^[\p{Script=Han}]{2,10}$/u.test(item) && !/[他你她们和与或哪谁的]/u.test(item))
            return { item, open, close, today: label.startsWith('今天') };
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
    const starts = open.test(line);
    if (starts === close.test(line) || line.split(item).length !== 2)
        return;
    const parts = line.split(',');
    const action = starts ? open : close;
    if (line.split(action).length !== 2)
        return;
    const clock = parts.findIndex((p) => p.includes('@'));
    const i = parts.findIndex((p) => p.includes(item) && action.test(p));
    if (i < 0 || parts.length > 3 || Math.abs(i - clock) > 1)
        return;
    if (clock !== i && !receipt.test(parts[clock]))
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
    const context = lead.exec(prefix);
    if (!context)
        return;
    if (adjacent !== undefined) {
        if (!/^[了好过]?$/u.test(adjacent) ||
            !/^(?:(?:的时间是)?(?:次日|第二天|翌日)?@)?$/u.test(after))
            return;
    }
    else {
        const [gap, tail] = after.split(action);
        if (context[1] || !/^(?:在|于|是|才|刚|就|已经|@|了|被|我|把)*$/u.test(gap))
            return;
        if (!/^[了好]?(?:柜子|柜中|柜里)?(?:次日|第二天|翌日)?@?$/u.test(tail))
            return;
    }
    const yesterday = /昨[天晚夜日]/u.test(line);
    const current = /今[天晚早日]/u.test(line);
    const next = /次日|第二天|翌日/u.test(line);
    if ([yesterday, current, next].filter(Boolean).length > 1)
        return;
    const day = yesterday ? 'yesterday' : current ? 'today' : next ? 'next' : undefined;
    return { time, starts, day, location: context[1] };
}
const unitRequest = '(多久|多长时间|多少分钟|几分钟|几小时几分钟)';
const openingHours = exact('([\\p{Script=Han}]{2,12}?)((?:周|星期|礼拜)[一二三四五六日天])全天(?:开放|营业)' + unitRequest);
const netHours = exact('(?:扣除|除去|去掉)(?:中场)?休息[，,](今天|昨天)([\\p{Script=Han}]{2,10}?)(?:实际|一共)(?:上了|持续了|用了)' +
    unitRequest);
const overnightSleep = exact('我(?:这|那)一觉睡了' + unitRequest);
const validName = (s) => !ambiguous.test(s) && !/[我你他她的和与]|昨天|今天|周[一二三四五六日天]/u.test(s);
const visit = exact('(今天|昨天)?我?(?:这[次趟])?在([\\p{Script=Han}]{2,12}?)(?:(从签到到签退)(?:一共|总共)?(?:用了|耗时)?|(?:一共|总共)?(?:停留|待|呆)了?)' +
    unitRequest);
const dateFirst = (s) => s.replace(/^我(今天|昨天|次日|第二天|翌日)/u, '$1我');
// Attendance and physical presence have different endpoints. Require the
// same complete place name and the speaker's own action at each clock.
function visitPoint(record, [, date, place, attendance]) {
    const stamp = clockRecord(record.replace(/出来(?=看了)/u, '出来时'));
    if (!stamp || !validName(place))
        return;
    const line = dateFirst(stamp.marked);
    const tag = /^(今天|昨天|次日|第二天|翌日)/u.exec(line)?.[0] ?? '';
    if (date && date !== tag)
        return;
    const day = !tag ? undefined : tag === '今天' ? 'today' : tag === '昨天' ? 'yesterday' : 'next';
    const body = line.slice(tag.length);
    const entry = exact(`(?:[早午晚]饭后,?)?我去${place}(?:[借还看买取办打练][\\p{Script=Han}]{1,3})?,进门@`);
    if (!attendance && entry.test(body))
        return { time: stamp.time, starts: true, day };
    const timed = /^(?:(?:@,?我|我[在于]?@,?)(.+)|我(.+?)(?:的时间是)?@)$/u.exec(body);
    if (!timed)
        return;
    const action = timed[1] ?? timed[2];
    const enter = attendance ? `在${place}签到` : `(?:(?:进入|走进|到达|抵达)了?|进了|到了)${place}`;
    const exit = attendance ? `在${place}签退` : `(?:离开了?${place}|从${place}出来了?)`;
    const starts = exact(enter).test(action);
    if (!starts && !exact(exit).test(action))
        return;
    return { time: stamp.time, starts, day };
}
export function asksElapsed(q) {
    if (observations.some(([pattern]) => pattern.test(q)))
        return true;
    if (visit.test(dateFirst(q)))
        return true;
    const m = request.exec(q);
    if (!m)
        return false;
    if (binding(m))
        return true;
    const [, , from, to] = m;
    return !!from && endpoints.some(([a, b]) => matches(from, a) && endMatches(to, b));
}
function endpoint(text, [, event, from, to]) {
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
        const starts = matches(action, start);
        if (!starts && !matches(action, end))
            continue;
        if (from && (starts ? from !== action : !endMatches(to, action)))
            return;
        return { time, kind, starts, day: day.test(rest) ? 'next' : undefined };
    }
}
export const wallTime = (n) => [Math.floor(n / 60), n % 60].map((x) => String(x).padStart(2, '0')).join(':');
function duration(minutes, unit, formula, anchor) {
    if (minutes <= 0)
        return;
    const hours = Math.floor(minutes / 60), rest = minutes % 60;
    const answer = !hours || (unit.endsWith('分钟') && !unit.includes('小时'))
        ? minutes + '分钟'
        : hours + '小时' + (rest ? rest + '分钟' : '');
    return { answer, calculation: formula + ' = ' + minutes + '分钟', anchors: [anchor] };
}
// Two clocks establish a gross interval. Only subtract a named interruption
// when the second observation explicitly says the activity stopped for it.
function observed(start, end, unit, anchor, pause) {
    const from = slotClock(start), to = slotClock(end);
    const excluded = pause ? lengthOf(pause) : 0;
    if (from === undefined || to === undefined || excluded === undefined)
        return;
    const formula = wallTime(to) + ' − ' + wallTime(from) + (excluded ? ' − ' + excluded + '分钟' : '');
    return duration(to - from - excluded, unit, formula, anchor);
}
function activeTime([, pause, event, unit], [a, b]) {
    if (!validName(pause + event) || pause === event)
        return;
    const start = exact(`((?:周|星期)[一二三四五六日天])?我从(.{2,12})开始${event}`).exec(a);
    const finish = exact(`我一直(${event}|${event[0]})到(.{2,12})[，,](?:期间|中间)有(.{2,14})在${pause}[，,]${pause}时没\\1`).exec(b);
    if (!start || !finish)
        return;
    const result = observed(start[2], finish[2], unit, event, finish[3]);
    if (result)
        return { ...result, sameWeek: !!start[1] };
}
function waitingTime([, open, unit, close], [a, b]) {
    const receipt = '(?:小票|凭条|回执)上?(?:印的时间是|显示)';
    const first = exact(`(?:今天|昨天)?我在([\\p{Script=Han}]{2,10})${open}(?:[，,]${receipt}|(?:的时候|时)是?)(.{2,12})`).exec(a);
    if (!first || !validName(first[1] + open + close) || open === close)
        return;
    const site = first[1];
    const last = exact(`(?:我在${site}|${site}(?:大厅)?的钟(?:走得很准)?[，,])等到(.{2,12})才(?:终于)?${close}我[，,](?:中间|中途)没离开`).exec(b);
    if (last)
        return observed(first[2], last[1], unit, site);
}
// A measured duration can establish a midnight crossing. Two bare clock
// readings still need a day marker, and the requested period must agree.
function reached([, kind, place, period], [a, b]) {
    const stamp = clockRecord(a);
    if (!stamp || !validName(kind + place))
        return;
    const start = /^(?:[昨今]天)?(?:(早上|上午|下午|晚上)的?)?(?:[早晚夜]班)?([\p{Script=Han}]{2,8}?)是?@从([\p{Script=Han}]{2,8})([开驶飞])出(?:来)?的?$/u.exec(stamp.marked);
    if (!start ||
        !validName(start[2] + start[3]) ||
        !fitsPeriod(start[1], Math.floor(stamp.time / 60)))
        return;
    const [, , subject, , action] = start;
    const end = exact(`${subject}${action}了(.{2,14}?)就?到了(我下${kind}的)?${place}`).exec(b);
    if (!end || (!end[2] && !subject.endsWith(kind)))
        return;
    const span = lengthOf(end[1]);
    if (!span || span >= 1440)
        return;
    const target = (stamp.time + span) % 1440;
    if (!fitsPeriod(period, Math.floor(target / 60)))
        return;
    const answer = wallTime(target);
    const calculation = wallTime(stamp.time) + ' + ' + span + '分钟 = ' + (target < stamp.time ? '次日' : '') + answer;
    return { answer, calculation, anchors: [subject, place] };
}
const observations = [
    [openingHours, continuousService],
    [netHours, excludingBreak],
    [overnightSleep, sleepInterval],
    [
        exact(`(?:这次)?(?:不算|扣除|除去)([\\p{Script=Han}]{2,8})[，,]我?实际([\\p{Script=Han}]{2,10}?)了?${unitRequest}`),
        activeTime,
    ],
    [
        exact(`我([\\p{Script=Han}]{2,6})后等了${unitRequest}才被([\\p{Script=Han}]{2,6})`),
        waitingTime,
    ],
    [
        /^[这那][趟班]([\p{Script=Han}]{1,8})到([\p{Script=Han}]{2,10})时是?(凌晨|早上|上午|中午|下午|晚上)几点(?:几分)?$/u,
        reached,
    ],
];
// Opening and closing alone cannot establish the absence of a lunch break.
function continuousService([, place, date, unit], [a, b]) {
    if (!validName(place))
        return;
    const tag = place + '(?:周|星期|礼拜)' + date.slice(-1).replace(/[天日]/u, '[天日]');
    const first = exact('(?:我常去的|[这那]家)?' + tag + '(.{2,12})(?:开门|开馆|开始营业)');
    const last = exact('(?:我常去的|[这那]家)?' +
        tag +
        '(?:中午不休息|中午不休|全天连续开放|中间不休息)[，,](.{2,12}?)才?(?:闭馆|关门|打烊|停止营业)');
    const start = first.exec(a) ?? first.exec(b);
    if (!start)
        return;
    const end = last.exec(start.input === a ? b : a);
    if (!end)
        return;
    const result = observed(start[1], end[1], unit, place);
    if (result)
        return { ...result, sameWeek: true };
}
function excludingBreak([, date, event, unit], [a, b]) {
    if (!validName(event))
        return;
    const gross = exact(date +
        event +
        '(?:从开始到结束)?(?:一共|总共|共计)是?(.{2,14})[，,](?:算上|包含|包括)了?(?:中场)?休息');
    const pause = exact(date + event + '(?:中间)?只休息了一次[，,]休息了(.{2,14})');
    const span = gross.exec(a) ?? gross.exec(b);
    if (!span)
        return;
    const rest = pause.exec(span.input === a ? b : a);
    if (!rest)
        return;
    const total = lengthOf(span[1]), excluded = lengthOf(rest[1]);
    if (!total || total > 1440 || !excluded)
        return;
    return duration(total - excluded, unit, total + '分钟 − ' + excluded + '分钟', event);
}
// An alarm is a waking time only if the speaker explicitly woke immediately.
function sleepInterval([, unit], [a, b]) {
    const night = /^昨晚我在?(.{2,12}?)就?(?:入睡|睡着)了[，,](?:半夜|中途|整夜)(?:一次也)?没醒过?$/u;
    const morning = /^今早(?:我在?(.{2,12})醒了|闹钟在(.{2,12})响起[，,]我(?:听到第一声就|立刻|马上)醒了)$/u;
    const start = night.exec(a) ?? night.exec(b);
    if (!start)
        return;
    const end = morning.exec(start.input === a ? b : a);
    if (!end)
        return;
    const from = slotClock('晚上' + start[1]), to = slotClock('早上' + (end[1] || end[2]));
    if (from === undefined || to === undefined)
        return;
    return duration(1440 + to - from, unit, '次日' + wallTime(to) + ' − ' + wallTime(from), '昨晚');
}
export function elapsedPlan(q, lines) {
    for (const [pattern, solve] of observations) {
        const match = pattern.exec(q);
        if (match)
            return solve(match, lines);
    }
    if (ambiguous.test(q))
        return;
    const stay = visit.exec(dateFirst(q));
    if (stay)
        return interval(lines.map((line) => visitPoint(line, stay)), stay[4], stay[2]);
    const m = request.exec(q);
    if (!m)
        return;
    const spec = binding(m);
    const points = lines.map((line) => (spec ? boundTime(line, spec) : endpoint(line, m)));
    return interval(points, m[4], spec?.item ?? m[1]);
}
function interval([a, b], unit, anchor) {
    if (!a || !b || a.kind !== b.kind || a.starts === b.starts)
        return;
    if (a.location && b.location && a.location !== b.location)
        return;
    const [start, end] = a.starts ? [a, b] : [b, a];
    const overnight = end.day === 'next' || (start.day === 'yesterday' && end.day === 'today');
    if (start.day === 'next' || (!overnight && start.day !== end.day))
        return;
    const minutes = end.time - start.time + (overnight ? 1440 : 0);
    const formula = (overnight ? '次日' : '') + wallTime(end.time) + ' − ' + wallTime(start.time);
    return duration(minutes, unit, formula, anchor);
}
