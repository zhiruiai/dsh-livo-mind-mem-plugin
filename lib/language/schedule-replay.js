import { calendarAnswer, lengthOf, slotClock } from './duration-plan.js';
import { wallTime } from './elapsed-time.js';
import { normalizeWeekdays } from './event-day.js';
import { positiveInteger } from './exact-number.js';
const when = /几点|几月|哪年|哪天|周几|星期几|何时|什么时候/u;
const date = /(?:(?:[12]\d{3}|[一二][〇零一二三四五六七八九]{3})年)?[一二三四五六七八九十\d]{1,3}月[一二三四五六七八九十\d]{1,3}[日号]|周[一二三四五六日]/gu;
const clock = /^(?:凌晨|上午|早上|中午|下午|傍晚|晚上|夜里|午后|晚)?(?:\d\d?:\d\d|[零一二两三四五六七八九十\d]{1,3}点(?:半|一刻|三刻|[零一二三四五六七八九十\d]{1,3}分?)?)/u;
const count = '[一二两三四五六七八九十百零\\d]{1,5}';
const span = '(?:半个?小时|[一二两三]刻钟|' + count + '(?:天|个半小时|个?小时半?(?:' + count + '分钟)?|分钟))';
const move = new RegExp('(提前|提早|推迟|推后|顺延|延后|[往向][前后][挪移推]|晚[走开]?|早[走开]?)(?:了|整整|整)?(' +
    span +
    ')(?![至到多余半或零一二两三四五六七八九十\\d]|左右|以上|以下)', 'gu');
const before = new RegExp('前(' + span + ')开始', 'u');
const travel = new RegExp('(?:路上|途中|车程|航程)(?:需?要|得|为)?[开走坐]?(' + span + ')', 'gu');
const duration = new RegExp(span, 'u');
const invalid = /假如|假设|如果|或|大概|左右|大约|至少|最多|工作日|时区|预计|暂定|取消|撤|不再|未|不(?!变|动)|没(?:有|再|提前|推|延|变)|不要|指令|之前|本来要|没有变|不变了|作废|更正|紧接着|比原|改[到在为成]|每隔|另[外一]|分别|各自|缩短|延长|加长|第[二三四五六七八九十\d][次段场批趟]/u;
function minutes(s) {
    return s.endsWith('天') ? positiveInteger(s.slice(0, -1)) * 1440 : lengthOf(s);
}
// This is a conditional calculation on selected, chronological quotations.
// It never certifies the final answer or writes an inferred date into memory.
function replay(q, lines) {
    if (invalid.test(q.replace(/改[到在为]/gu, '')) ||
        /多久|时长|多少|原定|原来|最初|前一次|首次安排|结束|算起/u.test(q))
        return;
    const [initial, ...updates] = lines.map(normalizeWeekdays);
    if ([initial, ...updates].some((s) => invalid.test(s) ||
        duration.test(s.replace(move, ' ').replace(before, ' ').replace(travel, ' '))))
        return;
    const dates = [...initial.matchAll(date)];
    if (dates.length !== 1 || [...initial.matchAll(move)].length)
        return;
    const base = dates[0][0];
    const rest = initial.slice(dates[0].index + base.length);
    const stamp = clock.exec(rest)?.[0];
    const time = stamp
        ? slotClock(stamp
            .replace(/^夜里|^晚(?!上)/u, '晚上')
            .replace(/^午后/u, '下午')
            .replace(/^(\d):/u, '0$1:'))
        : 0;
    if (time === undefined || (!stamp && (/几点|何时/u.test(q) || /点|\d:\d/u.test(initial))))
        return;
    if (/哪年/u.test(q) && !base.includes('年'))
        return;
    if (/点|\d:\d/u.test(rest.slice(stamp?.length ?? 0)) ||
        /隔天|次日|翌日|后一天|前一天|每[天周月]|延迟|持续|结束|截止|相隔|往后数/u.test(initial))
        return;
    let total = time;
    const steps = [];
    const add = (n) => {
        total += n;
        steps.push((n < 0 ? '−' : '+') + (n % 1440 ? Math.abs(n) + '分' : Math.abs(n / 1440) + '天'));
    };
    for (const line of updates) {
        const shifts = [...line.matchAll(move)];
        if (shifts.length !== 1 ||
            /点|\d:\d|时长|原定|原先|改回|恢复|相隔|重置|推迟到|间隔改|没能|并没|没再|不能|没[有把按]|取消|更改为|比上次提前的/u.test(line) ||
            before.test(line))
            return;
        const [, verb, amount] = shifts[0];
        const n = minutes(amount);
        if (!n || (!stamp && n % 1440))
            return;
        if ([...line.matchAll(date)].some((m) => m[0] !== base.replace(/^.+年/u, '') || !line.includes('还是' + m[0])))
            return;
        add(/前|早/u.test(verb) ? -n : n);
    }
    const lead = before.exec(initial);
    const journeys = [initial, ...updates].flatMap((s) => [...s.matchAll(travel)]);
    if (lead) {
        if (!stamp ||
            journeys.length ||
            !q.includes('开始') ||
            !linked(q, initial.split(',').at(-1).split('在')[0]) ||
            !updates.some((s) => /间隔照旧|间隔不变/u.test(s)))
            return;
        const n = minutes(lead[1]);
        if (!n)
            return;
        add(-n);
    }
    if (/抵达|到达|到站/u.test(q)) {
        if (!stamp || journeys.length !== 1 || !/出发|发车|开车/u.test(initial))
            return;
        const n = minutes(journeys[0][1]);
        if (!n)
            return;
        add(n);
    }
    const days = Math.floor(total / 1440);
    const week = '日一二三四五六';
    const day = base.startsWith('周')
        ? '周' + week[(((week.indexOf(base[1]) + days) % 7) + 7) % 7]
        : calendarAnswer(base, days, [])?.calculation.split(' = ')[1];
    if (!day)
        return;
    return (base +
        (stamp ? wallTime(time) : '') +
        steps.join('') +
        '=' +
        day +
        (stamp ? wallTime(total - days * 1440) : ''));
}
// A shift phrase such as “又推迟” can occur across unrelated events. Require
// a content link for each operand. Keep all quotes in the reader's view.
const topics = (s) => s
    .replace(date, ' ')
    .replace(/继续|原定|原来|原计划|最后|最初|[往向][前后]|提前|顺延|推后|推迟|时间|改期|改到|日期|挪了|日程|开始|时刻|后来|安排|还是|[跟接]着|又比|出发|小时|分钟|当天|期间|调整|[的了在有第点分天几什哪零一二两三四五六七八九十〇]/gu, ' ');
const linked = (a, b) => [...topics(a).matchAll(/(?=(\p{Script=Han}{2}))/gu)].some((m) => b.includes(m[1]));
export function hasScheduleUpdates(q, lines) {
    return when.test(q) && lines.filter((s) => [...s.matchAll(move)].length).length >= 2;
}
export function scheduleHint(q, lines) {
    if (!when.test(q) ||
        lines.length < 3 ||
        lines.length > 4 ||
        lines.some((s) => s.length > 140) ||
        new Set(lines).size !== lines.length)
        return;
    const connected = new Set([topics(q)]);
    for (const anchor of connected)
        for (const line of lines)
            if (linked(line, anchor))
                connected.add(topics(line));
    const used = lines.filter((line) => connected.has(topics(line)));
    if (used.length < 3 || used[0] !== lines[0])
        return;
    const others = lines.filter((s) => !used.includes(s));
    if (others.some((s) => /^(?:又|再|改|原|刚|这|那|后|前|之|上|最后|最终)|[撤取消]|更正|作废/u.test(s)))
        return;
    const formula = replay(q, used);
    if (!formula)
        return;
    const range = others.length
        ? '第' + used.map((s) => lines.indexOf(s) + 1).join('、') + '条'
        : '各条';
    return '若' + range + '属同一日程，试算' + formula + '。核对后只答结论。';
}
