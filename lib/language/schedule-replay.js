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
const travel = new RegExp('(?:路上|途中|车程|航程|到\\p{Script=Han}{2,6}(?=要航行))(?:需?要|得|为)?(?:[开走坐]|航行)?(' +
    span +
    ')', 'gu');
const duration = new RegExp(span, 'u');
const invalid = /假如|假设|如果|或|可能|也许|估计|大致|大概|应该|据说|听说|貌似|左右|大约|至少|最多|工作日|时区|预计|暂定|取消|撤|未|不(?!变|动)|没(?:有|能|再|提前|推|延|变)|指令|之前|本来要|不变了|作废|更正|紧接着|比原|改[到在为成]|每隔|另[外一]|分别|各自|缩短|延长|加长|第[二三四五六七八九十\d][次段场批趟]/u;
function minutes(s) {
    return s.endsWith('天') ? positiveInteger(s.slice(0, -1)) * 1440 : lengthOf(s);
}
// A timestamp, one baseline duration, then a separate adjustment. Only
// count a stop on a normal-speed leg or a delta to the very same process.
function elapsed(q, [start, plan, change]) {
    const base = duration.exec(plan), delta = duration.exec(change);
    if (!base ||
        !delta ||
        !start ||
        duration.test(start) ||
        !/^[。.]?$/u.test(plan.slice(base.index + base[0].length)) ||
        duration.test(change.slice(delta.index + delta[0].length)) ||
        invalid.test(start + plan + change.replace(/等另一(?=[辆条艘])/u, '等').replace(/缩短|延长/u, '')) ||
        /包括|包含|另算|已含|停过|大致|等了|重复|改期|再加|还要|延误|耽搁|多花|绕行|没|超过|撤回|[零一二三四五六七八九十\d]点|\d:\d/u.test(plan + change) ||
        [...(plan + change).matchAll(date)].length)
        return;
    const n = minutes(base[0]), extra = minutes(delta[0]);
    if (!n || !extra)
        return;
    const before = plan.slice(0, base.index), prefix = change.slice(0, delta.index);
    const tail = change.slice(delta.index + delta[0].length);
    const route = /^(\p{Script=Han}{2,8})从(\p{Script=Han}{2,8})到(\p{Script=Han}{2,8})按(正常(?:航速|车速|速度))(?:得|要|需要)(?:开|走|航行)?$/u.exec(before);
    if (route) {
        const [, name, from, to, speed] = route;
        if (q.includes(name) &&
            q.includes('到达' + to) &&
            start.includes(name) &&
            start.includes('从' + from + '出发') &&
            prefix === '去' + to + '的途中' + name + '停了' &&
            tail.includes('其余时间都按' + speed))
            return [n, extra];
        return;
    }
    const process = /的(\p{Script=Han}{2,5})时间(缩短|延长)了?$/u.exec(prefix);
    const end = /^[,，](?:到点|到时间)(?:就|马上|立即)(\p{Script=Han}{2})(?:来了?|了)?[。.]?$/u.exec(tail);
    if (!process ||
        !end ||
        !q.includes(end[1]) ||
        !start.includes(process[1]) ||
        !before.includes(process[1]) ||
        !/放进|放入|开始/u.test(start) ||
        !/(?:待|需|要|耗时|用时)$/u.test(before) ||
        ![...topics(q).matchAll(/(?=(\p{Script=Han}{2}))/gu)].some(([, w]) => !/这批|那批|这次|上次/u.test(w) &&
            start.includes(w) &&
            before.includes(w) &&
            prefix.slice(0, process.index).includes(w)))
        return;
    const offset = process[2] === '缩短' ? -extra : extra;
    if (n + offset > 0)
        return [n, offset];
}
// A duration change belongs to the named stage immediately before it.
// Keep the two balances separate so neither stage can go below zero.
function phases(q, lines) {
    if (lines.length < 3 ||
        lines.length > 4 ||
        !q.includes('几点') ||
        /同时|重叠|穿插|中断|暂停|停了|提前|顺延|推迟|不含|包括|包含|工作日|时区|取消|约(?!好)|或|可能|估计|假如|如果|大概|左右|也许|不确定|预计|至少|撤|作废|未|没|不(?:是|会|用|需|能|再|应)|指令|据说|听说|暂定|最多|应该|大致|假设|更正|多次|每次|每隔|直到|改为|改到|另外|另一|隔壁|改回|恢复|超过|不到/u.test(lines.join('\n')) ||
        lines.slice(1).some((s) => /点|\d:\d/u.test(s) || [...s.matchAll(date)].length))
        return;
    const forms = lines.map((s) => [...s.matchAll(new RegExp(span, 'gu'))]);
    if (forms.some((m) => m.length !== 1))
        return;
    const parts = forms.map(([m], i) => ({
        name: lines[i].slice(0, m.index),
        value: minutes(m[0]),
        tail: lines[i].slice(m.index + m[0].length),
    }));
    const [a, b, c, d] = parts;
    if (!/计划|需|要|持续|历时|约好/u.test(a.name) ||
        !linked(a.name, b.name) ||
        !/后|接着|随后|一\p{Script=Han}{1,5}就/u.test(c.name) ||
        !/^(?:才|再|之后|后|[,，]\p{Script=Han}{1,5}完(?:马上|立即|就))/u.test(c.tail) ||
        ![...c.tail.matchAll(/(?=(\p{Script=Han}{2}))/gu)].some((m) => q.includes(m[1]) && !/才能|开始|然后|之后|以后|马上|立即/u.test(m[1])) ||
        parts.some((p) => p !== c && !/^[，。,.]?$/u.test(p.tail)))
        return;
    const adjusted = (step, delta) => {
        if (!delta)
            return step.value;
        const verb = /(?:比原(?:来|计划)|原先|原本)(?:再|还)?[多少]$|(?:延长|增加|缩短|时间加)了?$/u.exec(delta.name);
        if (!verb || !step.value || !delta.value)
            return;
        const target = delta.name.slice(0, verb.index).replace(/(?:的)?(?:时间|时长)$/u, '');
        const action = step.name.match(/(?:计划|约好|需|要)(\p{Script=Han}{1,6})$/u)?.[1];
        if (action && !target.endsWith(action))
            return;
        if (step === c && (!action || action.length < 2 || a.name.includes(action)))
            return;
        return step.value + (/缩短|少$/u.test(verb[0]) ? -delta.value : delta.value);
    };
    const first = adjusted(a, b), last = adjusted(c, d);
    if (first && last && first > 0 && last > 0)
        return [first, last];
}
// The same arithmetic serves both a tentative reading and a fully bound
// ledger. Only the latter can be used to answer without the reader.
function replay(q, lines) {
    if (invalid.test(q.replace(/改[到在为]/gu, '')) ||
        /多久|时长|多少|原定|原来|最初|前一次|首次安排|结束|算起/u.test(q))
        return;
    const [initial, ...updates] = lines.map(normalizeWeekdays);
    const stages = (updates.length === 2 && q.includes('几点') && elapsed(q, [initial, ...updates])) ||
        phases(q, [initial, ...updates]);
    if (!stages &&
        [initial, ...updates].some((s) => invalid.test(s) ||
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
    if (stages)
        stages.forEach(add);
    for (const line of stages ? [] : updates) {
        const shifts = [...line.matchAll(move)];
        if (shifts.length !== 1 ||
            /点|\d:\d|时长|原定|原先|改回|恢复|相隔|重置|推迟到|间隔改|并没|没[把按]|比上次提前的/u.test(line) ||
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
    if (!stages &&
        (/抵达|到达|到站/u.test(q) ||
            journeys.some((m) => m[0].startsWith('到') && q.includes(m[0].split('要')[0])))) {
        if (!stamp || journeys.length !== 1 || !/出发|发车|开车|起航|启程/u.test(initial))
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
    const year = /(?:[12]\d{3}|[一二][〇零一二三四五六七八九]{3})年/u.exec(q)?.[0];
    if (year &&
        !day.startsWith(year.replace(/[〇零一二三四五六七八九]/gu, (n) => String('零一二三四五六七八九'.indexOf(n === '〇' ? '零' : n)))))
        return;
    const answer = day + (stamp ? wallTime(total - days * 1440) : '');
    const calculation = base + (stamp ? wallTime(time) : '') + steps.join('') + '=' + answer;
    return { answer, calculation };
}
// A direct answer needs an exact event name on every line, a single
// calendar baseline and complete relative changes. Even an unnamed later
// statement may revise the plan. The caller rechecks visibility at delivery.
const namedDate = /^([\p{Script=Han}]{2,15}?)(?:的时间)?(?:最后|最终|现在|改期后)?(?:定在|是|在)?(几月几[日号])(几点(?:几分)?)?(开始|出发|开场|举行)?[？?]?$/u;
const datedStart = new RegExp('^(?:原定|原计划|定在|原先定在|原定在)(?:' +
    date.source +
    ')(?:' +
    clock.source.slice(1) +
    ')?(开始|出发|开场|举行)?$', 'u');
const shiftOnly = new RegExp('^(?:后来|随后|最后|最终)?(?:又|再)?' + move.source + '$', 'u');
export function datedSchedule(q, rows, blocked) {
    const query = namedDate.exec(q);
    if (!query || blocked(q.replace(/[？?]$/u, '')))
        return;
    const [, label, , at, action] = query;
    if (/[我他她你谁哪几这那每前后最第和与或把将不没未已再]|上次|下次|原定|原来|周[一二三四五六日天]|星期|礼拜|当天|改期|现在|计划|之前|以后|通知|据说|据悉|本周|本月/u.test(label))
        return;
    const evidence = rows
        .filter((r) => r.value.includes(label) && r.value !== q)
        .sort((a, b) => a.at - b.at);
    if (evidence.length < 3 || evidence.length > 4)
        return;
    const includeSince = evidence[0].at;
    if (rows.some((r) => r.at >= includeSince && r.value !== q && !evidence.includes(r)))
        return;
    const lines = [];
    for (const [i, { value, at: time }] of evidence.entries()) {
        if (!Number.isSafeInteger(time) ||
            time === evidence[i - 1]?.at ||
            !value.startsWith(label) ||
            blocked(value))
            return;
        const line = normalizeWeekdays(value.slice(label.length)).replace(/[。.]$/u, '');
        if (!i) {
            const start = datedStart.exec(line);
            if (!start ||
                !line.includes('月') ||
                !!at !== /点|:/u.test(line) ||
                (action && action !== start[1]))
                return;
        }
        else if (!shiftOnly.test(line))
            return;
        lines.push(line);
    }
    const result = replay(q, lines);
    if (result)
        return { ...result, anchors: [label], includeSince, evidence };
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
    const result = replay(q, used);
    if (!result)
        return;
    const range = others.length
        ? '第' + used.map((s) => lines.indexOf(s) + 1).join('、') + '条'
        : '各条';
    return '若' + range + '属同一日程，按日历核算 ' + result.calculation + '。只答等号后的日期时间。';
}
