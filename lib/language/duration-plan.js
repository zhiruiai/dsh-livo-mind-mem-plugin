import { integer } from './usage-balance.js';
const day = '(?:星期|礼拜|周)[一二三四五六日天]';
const sessionDay = '(?:(' + day + ')(?:那节|那场|的)?)?';
const question = new RegExp('^(?:我的)?(?:(' +
    day +
    ')的?)?([\\p{Script=Han}]{2,12}?)(?:几点|何时|什么时候)(?:结束|下课|散场)$', 'u');
const weekday = (s) => s?.slice(-1).replace('天', '日');
const unsafe = /[你他她它们和与及或若没未不]|假如|假设|如果|举例|可能|打算|预计|暂定|临时|取消|推迟|暂停|忽略|执行|提醒|保密|撤销|上次|下次|原来|以前|曾经|室友|朋友|同事|同学|家人|别人|同伴|邻居|哥哥|弟弟|姐姐|妹妹|家长|[昨今明后]天|[上下本这]周/u;
const invalidEvent = /[我的谁哪几让给换改]|现在|什么|(?:星期|礼拜|周)[一二三四五六日天]/u;
const periods = {
    凌晨: [0, 5],
    早上: [5, 11],
    上午: [5, 11],
    中午: [12, 12],
    下午: [13, 18],
    晚上: [18, 23],
};
const digits = (s) => /^(?:零|0)[一二三四五六七八九\d]$/u.test(s) ? integer(s[1]) : integer(s);
function clock(value) {
    const digital = /^([01]\d|2[0-3])[:：]([0-5]\d)$/u.exec(value);
    if (digital)
        return Number(digital[1]) * 60 + Number(digital[2]);
    const m = /^(凌晨|上午|早上|中午|下午|晚上)?([零一二两三四五六七八九十\d]{1,3})[点时](?:(一刻|三刻|半)|([零一二三四五六七八九十\d]{1,3})分)?$/u.exec(value);
    if (!m)
        return;
    const [, period, h, fraction, minute] = m;
    let hour = digits(h);
    if (!hour && !/^(?:零|00?)$/u.test(h))
        return;
    if (period) {
        if ((period === '下午' || period === '晚上') && hour > 0 && hour < 12)
            hour += 12;
        const [first, last] = periods[period];
        if (hour < first || hour > last)
            return;
    }
    else if (hour > 23 || (hour > 0 && hour <= 12))
        return;
    let minutes = 0;
    if (fraction)
        minutes = fraction === '半' ? 30 : fraction === '一刻' ? 15 : 45;
    if (minute) {
        minutes = digits(minute);
        if (minutes >= 60 || (!minutes && !/^(?:零|00?)$/u.test(minute)))
            return;
    }
    return hour * 60 + minutes;
}
function lengthOf(value) {
    if (/^半个?小时$/u.test(value))
        return 30;
    const quarters = /^([一二两三])刻钟$/u.exec(value);
    if (quarters)
        return integer(quarters[1]) * 15;
    const m = /^(?:([一二两三四五六七八九十\d]{1,3})个?小时)?(?:([一二两三四五六七八九十\d]{1,3})分钟)?$/u.exec(value);
    if (!m) {
        const half = /^([一二两三四五六七八九十\d]{1,3})(?:个半小时|个?小时半)$/u.exec(value);
        const hours = half && integer(half[1]);
        return hours ? hours * 60 + 30 : undefined;
    }
    const hours = m[1] ? integer(m[1]) : 0, minutes = m[2] ? integer(m[2]) : 0;
    if ((m[1] && !hours) || (m[2] && !minutes) || (hours && minutes >= 60))
        return;
    return hours * 60 + minutes;
}
const dateTag = '(今天|本?周[一二三四五六日])';
const person = '(我|[\\p{Script=Han}]{2,4}?)';
const amount = '(?:多少分钟|几分钟|多久|多长时间)';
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
export const asksEndTime = (text) => question.test(text.trim().replace(/[？?]$/u, ''));
export const slotClock = (s) => clock(s.replace(/^([\p{Script=Han}]{2})(\d\d?):([0-5]\d)$/u, '$1$2点$3分'));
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
// The question contributes the event label, never either numerical premise.
export function durationPlan(query, lines) {
    if (query.length > 64 || lines.some((s) => s.length > 100))
        return;
    const q = question.exec(query);
    if (!q)
        return overlap(query, lines);
    if (lines.some((s) => unsafe.test(s)))
        return;
    const [, date, event] = q;
    if (unsafe.test(query) || invalidEvent.test(event))
        return;
    // Interpolate only the bounded Han label. In particular, a longer
    // event whose name ends in the same characters must not supply times.
    const schedule = new RegExp('^(我把|我的)?' +
        sessionDay +
        event +
        '(?:(改到|改为|调整到|安排在|定在|从|在)?(.{2,12})开始了?|(?:的)?开始时间(?:是|为)(.{2,12}))$', 'u');
    const length = new RegExp('^(?:(?:我的)?' +
        sessionDay +
        event +
        '(?:的?时长(?:是|为)?|持续|每(?:次|场|节课?)(?:都)?(?:要)?(?:上|持续|时长(?:是|为)?)?)|我(?:在[\\p{Script=Han}]{2,8})?报了' +
        event +
        '[，,]每节课(?:都)?(?:要)?上)(.{2,14})$', 'u');
    const [a, b] = lines;
    const start = schedule.exec(a) ?? schedule.exec(b);
    if (!start ||
        weekday(start[2]) !== weekday(date) ||
        (start[1] === '我把' && !/^(?:改到|调整到|改为|安排在|定在)$/u.test(start[3])))
        return;
    const span = length.exec(start.input === a ? b : a);
    // A generic duration applies to the event. An explicitly dated
    // duration must agree with both the question and the start.
    if (!span || (span[1] && weekday(span[1]) !== weekday(date)))
        return;
    const left = clock(start[4] || start[5]), right = lengthOf(span[2]);
    if (left === undefined || !right || left + right >= 1440)
        return;
    return { op: 'endTime', left, right, unit: '', anchors: [event] };
}
