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
// The question contributes the event label, never either numerical premise.
export function durationPlan(query, lines) {
    if (query.length > 64 || lines.some((s) => s.length > 100 || unsafe.test(s)))
        return;
    const q = question.exec(query);
    if (!q)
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
