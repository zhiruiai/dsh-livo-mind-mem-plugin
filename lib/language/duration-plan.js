import { exact, positiveInteger as integer, matchRow } from './exact-number.js';
const day = '(?:星期|礼拜|周)[一二三四五六日天]';
const sessionDay = '(?:(' + day + ')(?:[这那][节场]|的)?)?';
const owner = '(?:我的|我(?=' + day + '))';
const starts = '(?:开始|开课|开场|开演|开映)';
const ends = '(?:结束|下课|散场)';
const session = `(?:按计划[，,])?${owner}?${sessionDay}([\\p{Script=Han}]{2,12}?)`;
const when = '(?:几点(?:几分)?|何时|什么时候)';
const endpointRequest = session + '(?:在|是)?(凌晨|上午|早上|中午|下午|傍晚|晚上)?' + when;
const askEnd = exact(endpointRequest + ends + '的?');
const askStart = exact(endpointRequest + starts + '的?');
const weekday = (s) => s?.slice(-1).replace('天', '日');
const unsafe = /[你他她它们和与及或若没未不]|假如|假设|如果|举例|可能|打算|预计|暂定|临时|取消|推迟|暂停|忽略|执行|提醒|保密|撤销|上次|下次|原来|以前|曾经|室友|朋友|同事|同学|家人|别人|同伴|邻居|哥哥|弟弟|姐姐|妹妹|家长|[昨今明后]天|[上下本这]周/u;
const invalidEvent = /[我的谁哪几让给换改]|现在|什么|(?:星期|礼拜|周)[一二三四五六日天]/u;
const periods = {
    凌晨: [0, 5],
    早上: [5, 11],
    上午: [5, 11],
    中午: [12, 12],
    下午: [13, 18],
    傍晚: [17, 19],
    晚上: [18, 23],
};
export function fitsPeriod(period, hour) {
    if (!period)
        return true;
    const range = periods[period];
    return !!range && range[0] <= hour && hour <= range[1];
}
function digits(s) {
    if (/^(?:零|00?)$/u.test(s))
        return 0;
    return integer(s.replace(/^[零0](?=[一二三四五六七八九\d]$)/u, '')) || NaN;
}
const fractions = { 一刻: 15, 半: 30, 三刻: 45 };
function clock(value) {
    const digital = /^([01]\d|2[0-3])[:：]([0-5]\d)$/u.exec(value);
    if (digital)
        return Number(digital[1]) * 60 + Number(digital[2]);
    // Spoken times can omit 分 after a complete minute (两点十五, 两点零五).
    value = value.replace(/点([零一二三四五六七八九十\d]{2,3})$/u, '点$1分');
    const m = /^(凌晨|上午|早上|中午|下午|傍晚|晚上)?([零一二两三四五六七八九十\d]{1,3})[点时](?:(一刻|三刻|半)|([零一二两三四五六七八九十\d]{1,3})分)?$/u.exec(value);
    if (!m)
        return;
    const [, period, h, fraction, minute] = m;
    let hour = digits(h);
    if (['下午', '傍晚', '晚上'].includes(period) && hour > 0 && hour < 12)
        hour += 12;
    if (period ? !fitsPeriod(period, hour) : hour > 0 && hour <= 12)
        return;
    const minutes = minute ? digits(minute) : (fractions[fraction] ?? 0);
    if (hour < 24 && minutes < 60)
        return hour * 60 + minutes;
}
export function lengthOf(value) {
    if (/^半个?小时$/u.test(value))
        return 30;
    const quarters = /^([一二两三])刻钟$/u.exec(value);
    if (quarters)
        return integer(quarters[1]) * 15;
    const whole = value
        .replace(/小时[零0](?=[一二三四五六七八九\d]分钟?$)/u, '小时')
        .replace(/小时([一二三四五六七八九十\d]{1,3})分$/u, '小时$1分钟')
        .replace(/^([一二两三四五六七八九十\d]{1,3})(?:个半小时|个?小时半)$/u, '$1小时30分钟');
    const m = /^(?:([一二两三四五六七八九十\d]{1,3})个?小时)?(?:([一二两三四五六七八九十\d]{1,4})分钟)?$/u.exec(whole);
    if (!m)
        return;
    const hours = m[1] ? integer(m[1]) : 0, minutes = m[2] ? integer(m[2]) : 0;
    if ((m[1] && !hours) || (m[2] && !minutes) || (hours && minutes >= 60))
        return;
    return hours * 60 + minutes;
}
const amount = '(?:多少分钟|几分钟|多久|多长时间)';
const askSpan = exact(session + '(?:一共|总共)?(?:上了|持续了?|用了|时长是?)' + amount);
const sumRequest = exact('(?:我把|我的)?([\\p{Script=Han}]{2,12}?)的?' +
    '(?:上下([集篇段部]|半场)|上([集篇段部]|半场)[和与]下\\3|第一([集篇段部场])[和与]第二\\4)' +
    '(?:(?:连着|连续|接着)(?:播放|放|听|看)[，,]?)?(?:一共|总共|合计|加起来)' +
    '(?:播放|放|听|看|持续了?|用了|时长是?|有)?' +
    amount);
export const asksDurationSum = (q) => sumRequest.test(q);
// Count each requested part once. An unnamed continuation is safe only
// after an explicit split into two parts, with the matching second label.
function durationSum(q, [a, b]) {
    if (unsafe.test(q[1]) || invalidEvent.test(q[1]))
        return;
    const [, title, combined, paired, ordinal] = q;
    const unit = combined ?? paired ?? ordinal;
    const first = (ordinal ? '第一' : '上') + unit;
    const second = (ordinal ? '第二' : '下') + unit;
    const subject = `(?:我的)?${title}的?`;
    const edited = '我刚?(?:剪完|录完|编辑完)[，,](?:最后|最终)?(?:保留了|留下了)';
    const span = `(?:的?时长[是为]?|持续了?|用了|有|长|${edited})?(.{2,14})`;
    const split = new RegExp(`^我把(?:家里的|自己的)?${title}(?:分|拆|剪|转)成了?两(?:${unit}|个(?:视频|音频))[，,](?=${first})`, 'u').exec(a);
    const prefix = split ? `(?:${subject})?` : subject;
    const part = exact(`${prefix}(${first}|${second})${span}`).exec(a.slice(split?.[0].length));
    if (!part)
        return;
    const other = part[1] === second ? first : second;
    const rest = exact(prefix + other + span).exec(b);
    if (!rest)
        return;
    const left = lengthOf(part[2]), right = lengthOf(rest[1]);
    if (!left || !right)
        return;
    return {
        op: 'durationSum',
        left,
        right,
        unit: '分钟',
        anchors: split ? [title, second] : [title],
    };
}
const dateTag = '(今天|本?周[一二三四五六日])';
const person = '(我|[\\p{Script=Han}]{2,4}?)';
const shared = '(?:共同|同时|都(?:能)?)(?:有空|空闲|空着)';
const activity = '([\\p{Script=Han}]{2,6}?)';
const askOverlap = new RegExp(`^${dateTag}?${person}(?:和|与|跟)${person}${dateTag}?的?` +
    `(?:(?:${shared}(?:的?时间)?|(?:空闲时间|空档)重叠了?)[有是]?${amount}` +
    `|有?${amount}${shared}|(?:最多)?(?:能|可以)?一起${activity}${amount})$`, 'u');
const scheduleText = (s) => s
    .normalize('NFKC')
    .replace(/星期|礼拜/gu, '周')
    .replace(/周天/gu, '周日')
    .replace(/这周/gu, '本周');
export const asksOverlap = (q) => askOverlap.test(scheduleText(q));
export const asksEndTime = (text) => askEnd.test(text.trim().replace(/[？?]$/u, ''));
export function asksStartTime(text) {
    const match = askStart.exec(text.trim().replace(/[？?]$/u, ''));
    return !!match && !invalidEvent.test(match[2]) && !unsafe.test(text);
}
export const slotClock = (s) => clock(s.replace(/^([\p{Script=Han}]{2})(\d\d?)[:：]([0-5]\d)$/u, '$1$2点$3分'));
function availability(line, who, date) {
    // Bind the person and the day to this window before parsing either clock.
    if (who !== '我') {
        const speaker = '(?:(?:和|跟|与)我(?:搭档|合作|组队)的|我的?(?:搭档|队友|同事))?';
        const report = new RegExp(`^${speaker}${who}(?:说|表示|告诉我)[,:]${date}(?:他|她|自己)`, 'u');
        line = line.replace(report, who + date);
    }
    const label = '的?(?:空闲时间|空闲时段|空档|有空的时间段?)[是为:]?';
    const statement = new RegExp(`^(?:(?:${who}${date}|${date}${who})(${label})?|${who}(${label})${date})` +
        '(?:只有|只在|从)?(.{2,14}?)(?:到|至|[-~—–])(.{2,14}?)' +
        `(都?(?:有空|空闲|空着)|(?:能|可以)${activity})?` +
        '(?:,(?:其他|其余)时间都?(?:排满了?|没空|有安排了?))?$', 'u').exec(line);
    if (!statement || !(statement[1] || statement[2] || statement[5]))
        return;
    const first = statement[3].trim(), last = statement[4].trim();
    const period = /^(?:凌晨|上午|早上|中午|下午|晚上)/u.exec(first)?.[0];
    const start = slotClock(first);
    const end = slotClock(last) ?? (period ? slotClock(period + last) : undefined);
    if (start === undefined || end === undefined || end <= start)
        return;
    return { who, start, end, activity: statement[6] };
}
function overlap(query, lines) {
    const match = askOverlap.exec(scheduleText(query));
    if (!match)
        return;
    const [, before, first, second, after, action] = match;
    if (Boolean(before) === Boolean(after) || first === second)
        return;
    if (action && (unsafe.test(action) || invalidEvent.test(action)))
        return;
    const date = before || after;
    const people = [first, second];
    const ambiguous = /[我跟的谁]|大家|某人|对方|双方|[两三多]人|周[一二三四五六日]/u;
    if (people.some((p) => p !== '我' && (unsafe.test(p) || ambiguous.test(p))))
        return;
    const [a, b] = lines.map((s) => {
        const line = scheduleText(s);
        return availability(line, first, date) ?? availability(line, second, date);
    });
    if (!a || !b || a.who === b.who)
        return;
    const activities = [a.activity, b.activity].filter(Boolean);
    if (activities.some((v) => v !== action) || (action && !activities.length))
        return;
    // The archive accepts two literal anchors. A bare 我 would match unrelated records.
    const owner = lines[a.who === '我' ? 0 : 1];
    const stamp = /今天|[本这]?(?:周|星期|礼拜)[一二三四五六日天]/u.exec(owner)?.[0];
    if (!stamp)
        return;
    const anchors = people.map((p) => (p === '我' ? (action ?? stamp) : p));
    if (anchors.some((term) => !lines.some((line) => line.includes(term))))
        return;
    return {
        op: 'overlap',
        left: Math.min(a.end, b.end),
        right: Math.max(a.start, b.start),
        unit: '分钟',
        anchors,
    };
}
// Interpolate only the bounded Han label. A longer event whose name ends
// in the same characters must never supply either clock.
function endpoint(event, date, finish, [a, b]) {
    const verb = finish ? ends : starts;
    const schedule = exact(`(我把|我(?:订|买票看)的[这那]场|${owner})?${sessionDay}${event}` +
        `(?:(改到|改为|调整到|安排在|定在|${finish ? '于' : '从'}|在)?(.{2,12}?)(?:准时)?${verb}了?|的?${verb}时间(?:是|为)(.{2,12}))`);
    const point = schedule.exec(a) ?? schedule.exec(b);
    if (!point ||
        weekday(point[2]) !== weekday(date) ||
        (point[1] === '我把' && !/^(?:改到|调整到|改为|安排在|定在)$/u.test(point[3])))
        return;
    const time = slotClock(point[4] || point[5]);
    if (time !== undefined)
        return { time, other: point.input === a ? b : a };
}
// Calendar arithmetic is independent of the host time zone. Where a recurring
// event gives only a month and day, all possible leap-year placements must
// give the same answer, including a leap day in the following year.
const count = '([一二两三四五六七八九十百零\\d]{1,5})';
const dayCount = count + '(?:天|个?自然日)';
const fullDate = '([12]\\d{3}|[一二][〇零一二三四五六七八九]{3})年';
const monthDay = count + '月' + count + '[号日]';
const calendarDay = exact('(?:' + fullDate + ')?' + monthDay);
export function calendarAnswer(date, days, anchors, source) {
    const parsed = calendarDay.exec(date);
    if (!parsed || Math.abs(days) > 366)
        return;
    const [, y, m, d] = parsed;
    const year = y
        ? Number(y.replace(/[〇零一二三四五六七八九]/gu, (s) => String('零一二三四五六七八九'.indexOf(s === '〇' ? '零' : s))))
        : undefined;
    const month = integer(m.replace(/^0(?=\d$)/u, ''));
    const day = integer(d.replace(/^0(?=\d$)/u, ''));
    if (!month || !day)
        return;
    let answer = '', resultYear = '';
    for (const base of year ? [year] : [1999, 2000, 2001, 2002]) {
        const stamp = new Date(Date.UTC(base, month - 1, day));
        if (stamp.getUTCMonth() !== month - 1 || stamp.getUTCDate() !== day)
            return;
        stamp.setUTCDate(day + days);
        const result = stamp.getUTCMonth() + 1 + '月' + stamp.getUTCDate() + '日';
        if (answer && answer !== result)
            return;
        answer = result;
        if (year)
            resultYear = stamp.getUTCFullYear() + '年';
    }
    const delta = (days < 0 ? ' − ' : ' + ') + Math.abs(days) + '天';
    const result = { answer, anchors, calculation: date + delta + ' = ' + resultYear + answer };
    if (source === undefined)
        return result;
    const recurrence = { source, year, month, day, days };
    return { ...result, recurrence };
}
const deadline = /^([这那][场次])?([\p{Script=Han}]{2,12}?)的([\p{Script=Han}]{0,5}截止日(?:期)?)是几月几[号日]$/u;
const recurrence = /^([\p{Script=Han}]{2,10}?)下(?:一)?次([\p{Script=Han}]{2,6})是几月几[号日]$/u;
const validity = /^([\p{Script=Han}]{1,8}[卡券票证])最后(?:能|可以)用到几月几[号日]$/u;
const reschedule = /^我?[本这]周改到(星期|礼拜|周)几上([\p{Script=Han}]{1,10}课)$/u;
const attendance = /^([\p{Script=Han}]{2,6})要求我(今天|明天)几点(?:几分)?(到场|到达|签到|集合|报到)$/u;
const plannedArrival = /^我(?:打算|计划)(今晚|明晚|今天|明天)几点(?:几分)?到达?([\p{Script=Han}]{2,10})$/u;
const adjusted = exact(`(今晚|明晚|今天|明天)的?([\\p{Script=Han}]{2,12}?)(?:调整到|改到|改为)${when}(${starts})`);
const stopCooking = exact(`我(?:最后|最终)?是?${when}(关火|停火)的?`);
const calendarPlans = [
    [deadline, calendarOffset],
    [recurrence, nextOccurrence],
    [validity, lastValidDay],
    [reschedule, movedWeekday],
    [attendance, arrival],
    [plannedArrival, ticketArrival],
    [adjusted, adjustedStart],
    [stopCooking, afterTimer],
];
// A statement may fill the requested slot literally. A date on another
// milestone or a clock on the related activity cannot fill that slot.
export function asksCalendarPlan(q, evidence = []) {
    if (!calendarPlans.some(([pattern]) => pattern.test(q)))
        return false;
    if (evidence.length !== 1)
        return true;
    const line = evidence[0].trim().replace(/[。.]$/u, '');
    const [before, after, extra] = q.split(/几月几[号日]|几点(?:几分)?|几/u);
    if (extra !== undefined)
        return true;
    if (!line.startsWith(before) || !line.endsWith(after))
        return true;
    const value = line.slice(before.length, line.length - after.length);
    if (reschedule.test(q))
        return !/^[一二三四五六日天]$/u.test(value);
    if ([attendance, plannedArrival, adjusted, stopCooking].some((p) => p.test(q)))
        return slotClock(value) === undefined;
    return !calendarDay.test(value);
}
const invalidLabel = (label) => unsafe.test(label) || invalidEvent.test(label);
// Both records must use the full name, even for a demonstrative in the query.
function calendarOffset(q, [a, b]) {
    const [, pointer, event, target] = q;
    const date = exact('(?:我们)?(?:[这那][场次])?([\\p{Script=Han}]{2,12}?)(?:定在|安排在|于)' +
        '(.{8,14}[号日])(开幕|开赛|开课|开始|出发|举行)');
    const first = date.exec(a) ?? date.exec(b);
    if (!first)
        return;
    const [, full, stamp, action] = first;
    if (!stamp.includes('年') ||
        invalidLabel(full + target) ||
        /上届|上回|去年|明年|原定|计划/u.test(full))
        return;
    if (full !== event && !(pointer && full.endsWith(event)))
        return;
    const offset = exact(full + '的' + target + '是' + action + '日(?:往|向)(前|后)推' + dayCount).exec(first.input === a ? b : a);
    if (!offset)
        return;
    const days = integer(offset[2]);
    if (days)
        return calendarAnswer(stamp, offset[1] === '前' ? -days : days, [event, target]);
}
function nextOccurrence([, group, event], [a, b]) {
    if (invalidLabel(group + event))
        return;
    const date = exact('(?:我们)?' + group + '(?:最近一次|上一次|上次)' + event + '是(.{3,14}[日号])');
    const last = date.exec(a) ?? date.exec(b);
    if (!last)
        return;
    const repeat = event === '聚会' ? '(?:聚会|聚)' : event;
    const interval = exact(group +
        '(?:固定)?每隔?(?:整整)?' +
        count +
        '(天|周|星期)' +
        repeat +
        '一次(?:[，,]接下来也照常)?').exec(last.input === a ? b : a);
    if (!interval)
        return;
    const n = integer(interval[1]);
    if (n)
        return calendarAnswer(last[1], n * (interval[2] === '天' ? 1 : 7), [group, event], last.input === a ? 0 : 1);
}
function lastValidDay([, item], [a, b]) {
    if (invalidLabel(item))
        return;
    const issue = exact('我在?(.{8,14}[日号])领(?:取|到)了(?:[\\p{Script=Han}]{1,5}[馆店站处]的)?(?:临时)?' + item).exec(a);
    if (!issue || !issue[1].includes('年') || unsafe.test(a.replace('临时' + item, item)))
        return;
    const kind = item.slice(-1);
    const rule = exact('(?:' +
        item +
        '|这张' +
        kind +
        ')从领' +
        kind +
        '当天算第一天[，,]我(?:总共|一共)(?:能|可以)用' +
        dayCount).exec(b);
    const n = rule && integer(rule[1]);
    if (n && n <= 366)
        return calendarAnswer(issue[1], n - 1, [item, '领' + kind]);
}
function movedWeekday([, prefix, event], [a, b]) {
    if (invalidLabel(event))
        return;
    const date = exact('我?[这本]周的?' + event + '原(?:本排|定)在(' + day + ')');
    const original = date.exec(a) ?? date.exec(b);
    if (!original)
        return;
    const change = exact('(?:(?:老师|教练)刚?通知[，,])?[本这]周' + event + '比原计划(?:往|向)(前|后)推' + dayCount).exec(original.input === a ? b : a);
    if (!change)
        return;
    const week = '一二三四五六日';
    const n = integer(change[2]);
    const earlier = change[1] === '前';
    const moved = week.indexOf(weekday(original[1])) + (earlier ? -n : n);
    if (!n || !week[moved])
        return;
    const answer = prefix + week[moved];
    return {
        answer,
        anchors: [event],
        sameWeek: true,
        calculation: original[1] + (earlier ? ' − ' : ' + ') + n + '天 = ' + answer,
    };
}
function adjustedStart([, date, event, action], [a, b]) {
    if (invalidLabel(event))
        return;
    const subject = date + '的?' + event;
    const original = exact(subject + '原(?:定|计划)在?(.{2,12})' + action).exec(a);
    const notice = '(?:(?:主办方|剧院|场馆|学校|老师|组委会)(?:刚刚?)?(?:发来?了?)?通知[，,])?';
    const change = exact(notice + subject + `要?比原计划(提前|推迟|延后)(.{2,14})(?:开始|${action})`).exec(b);
    if (!original || !change)
        return;
    const left = slotClock(original[1]);
    const period = date.endsWith('晚') ? '晚上' : undefined;
    if (left === undefined || !fitsPeriod(period, Math.floor(left / 60)))
        return;
    return shift(left, lengthOf(change[2]), change[1] === '提前', [event], period);
}
// The second observation must continue the same dish and cooking action.
function afterTimer([, stop], [a, b]) {
    const signal = /^我([煮炖蒸焖熬烧煲])([\p{Script=Han}]{1,8})的(定时器|计时器|闹钟)是?在?(.{2,12})响[的了]?$/u.exec(a);
    if (!signal)
        return;
    const [, verb, dish, timer, time] = signal;
    if (invalidLabel(dish))
        return;
    const continued = exact(`${timer}响(?:的时候|时)${dish}还没[好熟][，,]我(?:又|继续)(?:[大小中慢]火)?` +
        `${verb}了(?:整整)?(.{2,14})才${stop}`).exec(b);
    const left = slotClock(time);
    if (left === undefined || !continued)
        return;
    return shift(left, lengthOf(continued[1]), false, [timer, stop]);
}
function ticketArrival([, date, place], [a, b]) {
    if (invalidLabel(place))
        return;
    const ticket = exact('我(?:买|订|预订)了' +
        date +
        '(.{1,12})(开场|开演|开映|开赛|开始|发车|起飞)的([\\p{Script=Han}]{2,10})票');
    const record = ticket.exec(a) ?? ticket.exec(b);
    if (!record || invalidLabel(record[3]))
        return;
    const [, time, milestone, event] = record;
    const offset = exact('我(?:打算|计划)在' + event + milestone + '前(.{2,13})到达?' + place).exec(record.input === a ? b : a);
    if (!offset)
        return;
    const evening = date.endsWith('晚');
    const left = slotClock(time) ?? (evening ? slotClock('晚上' + time) : undefined);
    if (left === undefined)
        return;
    return shift(left, lengthOf(offset[1]), true, [event, place], evening ? '晚上' : undefined);
}
function arrival([, authority, date, action], [a, b]) {
    if (invalidLabel(authority))
        return;
    const rule = exact(authority +
        '要求我们?在' +
        date +
        '(?:([\\p{Script=Han}]{1,5}[团队班社])的)?' +
        '([\\p{Script=Han}]{2,10}?)(开始|开场|开演|开赛)前(.{2,14})' +
        action);
    const match = rule.exec(a) ?? rule.exec(b);
    if (!match)
        return;
    const [, team, event, milestone, span] = match;
    if (invalidLabel(event) || (team && invalidLabel(team)))
        return;
    // A qualifier on either side is part of the event's identity.
    const subject = team ? team + '的' + event : event;
    const start = exact(date + subject + '(?:定在|安排在|于)(.{2,12})' + milestone).exec(match.input === a ? b : a);
    if (!start)
        return;
    const left = slotClock(start[1]);
    if (left === undefined)
        return;
    return shift(left, lengthOf(span), true, [event, authority]);
}
// The question contributes the event label, never either numerical premise.
export function durationPlan(query, lines) {
    if (query.length > 64 || lines.some((s) => s.length > 100))
        return;
    for (const [pattern, solve] of calendarPlans) {
        const match = pattern.exec(query);
        if (match)
            return solve(match, lines);
    }
    const sum = sumRequest.exec(query);
    if (sum)
        return durationSum(sum, lines);
    const inverse = askStart.exec(query);
    const elapsed = askSpan.exec(query);
    const q = inverse ?? askEnd.exec(query) ?? elapsed;
    if (!q)
        return overlap(query, lines);
    const normalized = lines.map((s) => s.replace(/[，,]中途不休息$/u, ''));
    if (normalized.some((s) => unsafe.test(s)))
        return;
    const [, date, event, period] = q;
    if (unsafe.test(query) || invalidEvent.test(event))
        return;
    const point = endpoint(event, date, !!inverse, normalized);
    if (!point)
        return;
    const left = point.time;
    if (elapsed) {
        if (lines.some((s) => /改|调整|提前|延后/u.test(s)))
            return;
        const finish = endpoint(event, date, true, lines);
        if (!finish || finish.other === point.other || finish.time <= left)
            return;
        return {
            op: 'elapsed',
            left: finish.time,
            right: left,
            unit: '分钟',
            anchors: [event],
        };
    }
    const length = new RegExp(`^(?:${owner}?${sessionDay}${event}` +
        '(?:的?时长(?:是|为)?|持续了?|全程|(?:一共|总共)上|每(?:次|场|节课?)都?要?(?:上|持续|时长(?:是|为)?)?)' +
        `|(?:我从(?:开场|开头)(?:一直)?看到(?:片尾|散场|结尾)[，,])?整[场部]${event}(?:连字幕|含字幕)?(?:一共|总共|时长)` +
        `|我(?:在[\\p{Script=Han}]{2,8})?报了${event}[，,]每节课都?要?上)(.{2,14})$`, 'u');
    const span = length.exec(point.other);
    // A generic duration applies to the event. An explicitly dated
    // duration must agree with both the question and the known endpoint.
    if (!span || (span[1] && weekday(span[1]) !== weekday(date)))
        return;
    return shift(left, lengthOf(span[2]), !!inverse, [event], period);
}
const statement = (r) => r.value.trim().replace(/[。.]$/u, '');
// A self-contained change of class time cannot revise a separate
// headcount or shop calendar. An unscoped withdrawal still can.
export function isClassTimeChange(text) {
    const timing = /^(?:再?更正(?:一下)?|最终确认)?[，,]?(?:[这那]节课|(?:周[一二三四五六日])?[\p{Script=Han}]{2,9}课)(?:比原(?:计划|定时间)(?:提前|延后|推迟)|(?:的?时长改[为成]|[只仅]上)了?)(.{2,14}?)(?:开课|开始)?[。. ]?$/u.exec(text.trim());
    return !!timing && !!lengthOf(timing[1]);
}
// A later assertion can conflict with the first reported duration. Only a
// clear correction or explicit change of plan replaces a prior correction.
function courseHistory(subject, named, rows) {
    const change = exact('(再?更正(?:一下)?|最终确认)?[，,]?' +
        '(?:(' +
        subject +
        ')|[这那]节课)?' +
        '(?:(?:后来|实际(?:上)?|最终|最后|其实)[，,]?)?' +
        '(只上了|仅上了|的?时长改[成为]了?)(.{2,14})');
    const evidence = named.filter((r) => !change.test(statement(r)));
    if (evidence.length < 2 || evidence.length > 3)
        return;
    const last = evidence.at(-1);
    const tail = rows.filter((r) => r !== last && r.at >= last.at).sort((a, b) => a.at - b.at);
    const revisions = [];
    let minutes;
    let prior = last;
    for (const [i, row] of tail.entries()) {
        const match = change.exec(statement(row));
        if (!match)
            continue;
        const [, correction, target, verb, value] = match;
        if (!target &&
            ((tail[i - 1] ?? last) !== prior ||
                new Date(prior.at).toDateString() !== new Date(row.at).toDateString()))
            return;
        if (row.at === prior.at || row.at === tail[i + 1]?.at || row.at === tail[i - 1]?.at)
            return;
        if (revisions.length && !correction && !verb.includes('改'))
            return;
        minutes = lengthOf(value);
        if (!minutes)
            return;
        revisions.push(row);
        prior = row;
    }
    return { evidence, revisions, minutes };
}
// Keep the original duration in the proof even when a correction supersedes it.
export function revisedEnd(query, rows) {
    const q = askEnd.exec(query);
    if (!q?.[1] || unsafe.test(query))
        return;
    const label = /^(凌晨|上午|早上|中午|下午|傍晚|晚上|晚)?(?:的|[这那][节场])?([\p{Script=Han}]{2,12})$/u.exec(q[2]);
    if (!label || invalidLabel(label[2]))
        return;
    const [, slot, event] = label;
    const named = rows.filter((r) => r.value.includes(event)).sort((a, b) => a.at - b.at);
    if (named.length < 2 || named.some((r) => r.value.length > 100))
        return;
    const period = slot === '晚' ? '晚上' : slot;
    const qualifier = period === '晚上' ? '(?:晚上?)?' : period ? `(?:${period})?` : '';
    const subject = `${owner}?${q[1]}${qualifier}(?:的|[这那][节场])?${event}`;
    const history = event.endsWith('课')
        ? courseHistory(subject, named, rows)
        : { evidence: named, revisions: [], minutes: undefined };
    if (!history || history.evidence.length > 3)
        return;
    const { evidence, revisions, minutes } = history;
    const lines = evidence.map(statement);
    const find = matchRow(lines);
    const change = find(subject + '比原(?:定时间|计划)(提前|推迟|延后)了?(.{2,14})' + starts);
    if (!change && !revisions.length)
        return;
    const original = find(subject + (change ? '原(?:定|计划)' : '') + '在?(.{2,12})' + starts);
    const span = find(subject + '(?:从开始到结束(?:一共|总共)?|持续了?|的?时长[是为]?|全程)(.{2,14})');
    if (!original || !span || lines.length !== (change ? 3 : 2))
        return;
    if (change && lines.indexOf(original.input) >= lines.indexOf(change.input))
        return;
    const base = slotClock(original[1]);
    const duration = lengthOf(span[1]);
    const offset = change ? lengthOf(change[2]) : 0;
    if (base === undefined ||
        !duration ||
        offset === undefined ||
        !fitsPeriod(period, Math.floor(base / 60)))
        return;
    const delta = change?.[1] === '提前' ? -offset : offset;
    const start = base + delta;
    if (start < 0 || !fitsPeriod(period, Math.floor(start / 60)))
        return;
    evidence.push(...revisions);
    const plan = shift(start, minutes ?? duration, false, [event], q[3]);
    if (plan)
        return { ...plan, base, delta, evidence };
}
function shift(left, right, inverse, anchors, period) {
    if (!right || (inverse ? left < right : left + right >= 1440))
        return;
    const resultHour = Math.floor((inverse ? left - right : left + right) / 60);
    if (!fitsPeriod(period, resultHour))
        return;
    const op = inverse ? 'startTime' : 'endTime';
    return { op, left, right, unit: '', anchors };
}
