import { reasoningTask } from '../language/chinese.js';
import { quantityBridge, quantityStep } from './quantity-bridge.js';
import { timeRelations } from './time-relations.js';
import { fitsPeriod, lengthOf, slotClock } from '../language/duration-plan.js';
import { eventDay, normalizeWeekdays } from '../language/event-day.js';
import { wallTime } from '../language/elapsed-time.js';
const point = /(?<![\d:：])(?:\d{1,2}[:：]\d{2}|[零一二两三四五六七八九十\d]{1,3}[点时](?:半|[一三]刻|[零一二三四五六七八九十\d]{1,3}分?)?)(?![\d:：秒钟])/gu;
const span = /(?:[一二两三四五六七八九十\d]{1,3}个?半?小时(?:半|[零一二三四五六七八九十\d]{1,3}分钟?)?|半个?小时|[一二两三]刻钟|[一二两三四五六七八九十\d]{1,4}分钟)/gu;
// Compute only the arithmetic. Whether the two recollections refer to
// the same event is for the reader to check against the quoted originals.
const ambiguous = /大约|大概|约莫|约[凌早上下中晚一二三四五六七八九十\d]|左右|差不多|估计|有时|也许|可能|如果|或|[没未不]|改|更正|说错|暂停|取消|临时|晚点|时区|当地时间|朋友|同事|家人|别人|[你他她?？]|(?:^|[，,。])[小老阿]\p{Script=Han}{1,2}(?:的|说|在)|\d\.\d|[十\d]几|[十\d]到[一二三四五六七八九十\d]|[秒百千]|(?:小时|分钟|点|刻钟)(?:多|左右|以上|以内)/u;
const continuity = /(?:不能迟到|[，,](?:(?:中间|期间)一直没(?:有)?(?:开机?|停过?|恢复)|没有(?:续时|延长|中断)))[。.]?$/u;
const period = /凌晨|早上|上午|中午|下午|傍晚|晚上/gu;
function clock(s, fallback) {
    const matches = s.match(point) ?? [];
    if (matches.length !== 1)
        return;
    const periods = s.match(period) ?? [];
    if (periods.length > 1)
        return;
    const label = periods[0] ?? (/[:：]/u.test(matches[0]) ? '' : fallback);
    const time = slotClock((label ?? '') + matches[0]);
    if (time !== undefined && fitsPeriod(fallback, Math.floor(time / 60)))
        return time;
}
function interval(first, second, next, excluded) {
    const gross = second - first + (next ? 1440 : 0);
    if (gross <= excluded || gross > 1440)
        return;
    const pause = excluded ? ' − ' + excluded + '分钟' : '';
    return ((next ? '次日' : '') +
        wallTime(second) +
        ' − ' +
        wallTime(first) +
        pause +
        ' = ' +
        (gross - excluded) +
        '分钟');
}
const opening = /开始|开[场课演赛映播讲]/u;
const movement = /提前|提早|推迟|延迟|延后|顺延/u;
function sameDay([a, b, q]) {
    return (a.length <= 1 && b.length <= 1 && q.length <= 1 && a[0] === b[0] && (!q[0] || q[0] === a[0]));
}
function relativePeriod(text) {
    if (/[昨今明]晚/u.test(text))
        return '晚上';
    if (/[昨今明]早/u.test(text))
        return '早上';
}
// Match the full event label and endpoint before shifting a scheduled start.
// A reason for the change can mention a delay before the actual notice.
function shiftedStart(q, quotes) {
    const [base, notice] = movement.test(quotes[0]) ? quotes.toReversed() : quotes;
    const lines = [base, notice, q].map(normalizeWeekdays);
    const durations = notice.match(span);
    if (durations?.length !== 1 || notice.match(point) || base.match(span))
        return;
    if (ambiguous.test(base) || ambiguous.test(notice.replace(/晚点(?=[^，,。]+[，,])/u, '')))
        return;
    const dayPeriod = relativePeriod(base);
    const start = clock(base, dayPeriod);
    if (start === undefined || lines.some((s) => (s.match(period) ?? []).length > 1))
        return;
    if (!fitsPeriod(notice.match(period)?.[0], Math.floor(start / 60)))
        return;
    const actions = lines.map((s) => s.match(opening)?.[0]).filter((s) => s && s !== '开始');
    if (new Set(actions).size > 1)
        return;
    const [original, changed, query] = lines.map((s) => s
        .replace(/[。?]$/u, '')
        .replace(eventDay, '')
        .replace(period, '')
        .replace(opening, '开始')
        .replace(/(^|,|我[给为])的/gu, '$1'));
    const update = /^(\p{Script=Han}{2,20}?)(?:的?开始时间)?(?:现在|将|要|已经)?(?:比原计划)?~了?#(?:开始)?$/u.exec(changed.replace(span, '#').replace(movement, '~').split(',').at(-1));
    if (!update)
        return;
    const [, event] = update;
    const anchor = /^(?:我[给为])?(\p{Script=Han}{2,20}?)(?:(?:做|发|写|准备)了[^,]{1,10},)?(?:原定|原计划)(?:在|于)?@开始$/u.exec(original.replace(point, '@'));
    const request = /^(\p{Script=Han}{2,20}?)(?:现在|调整到|改到|改为|定在|是)?(?:几点(?:几分)?|何时|什么时候)开始$/u.exec(query.split(',').at(-1));
    if (anchor?.[1] !== event || request?.[1] !== event)
        return;
    const targetPeriod = q.match(period)?.[0] ?? dayPeriod;
    return clockShift(start, [lengthOf(durations[0]) ?? 0], /提[前早]/u.test(notice), targetPeriod);
}
const arrival = /,?(?:实际|最终|最后)(?:[是在]?(?:几点(?:几分)?|何时|什么时候)(?:到站|到达|抵达)的?|(?:到站|到达|抵达)(?:时间|时刻)?是?(?:几点(?:几分)?|何时|什么时候))[。?？]?$/u;
function shiftedArrival(q, quotes) {
    const [base, change] = quotes[0].match(span) ? quotes.toReversed() : quotes;
    const [request, plan, report] = [q, base, change].map((s) => normalizeWeekdays(s).replace(/[。?]$/u, ''));
    const name = request.replace(arrival, '');
    if (!/^[\p{Script=Han}A-Z\d]{2,24}$/u.test(name.replace(eventDay, '').replace(period, '')) ||
        !plan.startsWith(name) ||
        !report.startsWith(name))
        return;
    const original = /^,?(?:原定|时刻表(?:上)?(?:写的是|写着)?)(.{2,14})(?:到站|抵达|到达)$/u.exec(plan.slice(name.length));
    const shift = /^,?(?:比(?:时刻表|原计划))?(早到|晚到|延误|晚点)了?(.{2,14})$/u.exec(report.slice(name.length));
    if (!original || !shift || ambiguous.test(plan + report.replace('晚点', '')))
        return;
    const start = slotClock(original[1]);
    const labels = name.match(period) ?? [];
    const relative = relativePeriod(name);
    if (labels.length > 1 || (relative && labels.length))
        return;
    const label = labels[0] ?? relative;
    if (start !== undefined && fitsPeriod(label, Math.floor(start / 60)))
        return clockShift(start, [lengthOf(shift[2]) ?? 0], shift[1] === '早到', label);
}
function timeCheck(q, quotes) {
    const days = [...quotes, q].map((s) => normalizeWeekdays(s).match(eventDay) ?? []);
    if (arrival.test(q) && quotes.some((s) => /早到|晚到|延误|晚点/u.test(s)))
        return sameDay(days) ? shiftedArrival(q, quotes) : undefined;
    if (opening.test(q) && quotes.some((s) => movement.test(s))) {
        if (!sameDay(days) || quotes.join(',').split(movement).length !== 2)
            return;
        if (/之前|可能|原定|原计划|如果|[你他她不]/u.test(q) ||
            /撤回|作废|假设|拟定|暂定|打算|另|次日|翌日|前一天|[前后][早晚]|调整过|再次/u.test(quotes.join(',')))
            return;
        if (quotes.some((s) => /原定|原计划/u.test(s)))
            return shiftedStart(q, quotes);
        if (quotes.some((s) => /第.{1,3}场|[早午晚首末]场/u.test(s)))
            return;
    }
    let [a, b] = quotes;
    const omit = /(?:扣掉|扣除|去掉|除去|不算)(暂停|休息)(?:的?时间)?[，,]/u.exec(q)?.[1];
    const pair = omit && a.match(point);
    const split = pair && pair.length === 2;
    const uncertain = /计划|本来|打算|预计|中断|另|需要|预定|又要|原定|至少|至多|大致/u.test(a + b) ||
        /你|他|她|别人|同事|朋友/u.test(q);
    if (!/几点|何时|什么时候|多久|多少分钟|几分钟|多长时间/u.test(q) ||
        ambiguous.test((split ? a.replace(/到(?=\d{1,2}[:：])/u, '至') : a).replace(continuity, '')) ||
        ambiguous.test((split ? b.replace(omit, '') : b).replace(continuity, '')))
        return;
    if (new Set(days.flat().filter((d) => !/[天早晚]$/u.test(d))).size > 1)
        return;
    const topic = normalizeWeekdays(q)
        .replace(eventDay, ' ')
        .replace(period, ' ')
        .replace(/时间|开始|几点|结束|分钟|持续|一共|总共|用了|多久|[这那]次|我|的|实际/gu, ' ');
    const terms = Array.from(topic.matchAll(/(?=(\p{Script=Han}{2}))/gu), (m) => m[1]);
    // Preserve a named event at the start of the source, including its modifiers.
    const title = topic.trim().match(/^\p{Script=Han}{2,}/u)?.[0];
    if (title && a.startsWith(title) && !b.includes(title))
        return;
    const same = terms.some((word) => a.includes(word) && b.includes(word));
    if (split) {
        // Both clocks belong to one activity. Only a separate, explicitly internal pause counts.
        const rest = /^我?(\p{Script=Han}{2,12})?(?:中间|中途|这?期间)我?(?:因为?\p{Script=Han}{2,8})?(暂停|休息)了?#[。.]?$/u.exec(b.replace(span, '#'));
        const minutes = lengthOf(b.match(span)?.[0] ?? '');
        const cut = a.indexOf(pair[0]) + pair[0].length;
        const from = clock(a.slice(0, cut)), to = clock(a.slice(cut));
        const marked = a
            .replace(point, '@')
            .replace(/(?:早上|上午|中午|下午|晚上|凌晨|傍晚)(?=@)/gu, '');
        if (uncertain ||
            !minutes ||
            !rest ||
            rest[2] !== omit ||
            !/^(?:[昨今]天)?我/u.test(a) ||
            new Set((a + b + q).match(/[昨今明]天/gu)).size > 1 ||
            a.match(span) ||
            !/多久|多少分钟|几分钟|多长时间/u.test(q) ||
            !terms.some((w) => a.includes(w)) ||
            (rest[1] && !(a.includes(rest[1]) && q.includes(rest[1]))) ||
            !/(?:从@(?:到|至)(?:次日|翌日|第二天)?@|开始[^，。]*[，,]我?(?:到|在|于)?(?:次日|翌日|第二天)?@(?:才)?(?:结束|完成|收工|完了)了?[。.]?$)/u.test(marked) ||
            from === undefined ||
            to === undefined)
            return;
        return interval(from, to, /次日|翌日|第二天/u.test(a.slice(cut)), minutes);
    }
    // Only re-order an observed wait when the two endpoints have distinct roles.
    const wait = /我在(\p{Script=Han}{2,12}?)等(\p{Script=Han}{0,5}[车船])(?:等了?)?(?=多久|多少分钟|几分钟)/u.exec(q);
    const morning = wait && /早班[车船]/u.test(a + b);
    if (wait) {
        const [, stop, service] = wait;
        const arrival = new RegExp(`我(?:到${stop}(?:${service}站)?(?=的|时|[，,。])|在${stop}开始等)`, 'u');
        const boarded = new RegExp(`${service}(?:开|驶)?到${stop}(?=的|时|[，,。]).*我(?:马上|立刻)?就?上了?${service.at(-1)}`, 'u');
        if (arrival.test(b))
            [a, b] = [b, a];
        if (uncertain ||
            !sameDay(days) ||
            /时刻表|预告|应当|次日|第二天|翌日/u.test(a + b) ||
            !arrival.test(a) ||
            arrival.test(b) ||
            boarded.test(a) ||
            !boarded.test(b) ||
            (morning && /凌晨|中午|下午|傍晚|晚上|[昨今明]晚/u.test(a + b + q)))
            return;
    }
    const first = clock(a), second = clock(b, morning ? '早上' : undefined);
    if (first !== undefined && second !== undefined) {
        const subject = /^(?![我今昨]|次日|第二天|翌日)(\p{Script=Han}{2,4})(?=凌晨|早上|上午|下午|晚上|中午)/u.exec(b)?.[1];
        const endpoints = (/进门|进入/u.test(a) && /^离开/u.test(b)) ||
            (terms.some((word) => a.includes(word)) &&
                /开始/u.test(a) &&
                /^(?:次日|第二天|翌日)[\d:：]+(?:完成|结束)/u.test(b));
        if ((!same && !endpoints) ||
            (subject && !a.includes(subject)) ||
            /结束|完成|散场|离开/u.test(a) ||
            (/今[天早晨日]/u.test(a) && /昨[天晚夜日]/u.test(b)) ||
            !/多久|多少分钟|几分钟|多长时间/u.test(q) ||
            /开始|开场|出发|启动/u.test(b) ||
            a.match(span) ||
            /隔天|前天|上周|明天/u.test(a + b))
            return;
        const pause = /(?:扣掉|扣除|去掉|除去|不算)([^，,。]{2,10})[，,]/u.exec(q)?.[1];
        const breaks = b.match(span);
        let excluded = 0;
        if (pause || breaks || /休息|中途|间断|中断|扣除|去掉/u.test(a + b + q)) {
            if (!pause || breaks?.length !== 1 || /同时|一边|边.+边/u.test(b))
                return;
            const clause = b.split(/[，,。]/u).find((line) => line.includes(breaks[0]));
            if (!clause?.includes(pause) || !/中间|中途|期间/u.test(clause))
                return;
            excluded = lengthOf(breaks[0]) ?? 0;
            if (!excluded)
                return;
        }
        const next = /次日|第二天|翌日/u.test(b) || (/昨[天晚夜日]/u.test(a) && /今[天早晨日]/u.test(b));
        return interval(first, second, next, excluded);
    }
    const start = first ?? second;
    if (start === undefined || !/几点|何时|什么时候/u.test(q))
        return;
    const [timed, offset] = first === undefined ? [b, a] : [a, b];
    const owner = /^(?![这那我])(\p{Script=Han}{2,4})的/u.exec(offset)?.[1];
    if (owner && !timed.includes(owner) && !q.includes(owner))
        return;
    if (new Set((a + b + q).match(/[昨今明]天/gu)).size > 1)
        return;
    const spans = offset.match(span);
    if (timed.match(span) || offset.match(point) || !spans || spans.length > 2)
        return;
    const parts = spans.map((s) => lengthOf(s) ?? 0);
    const [prefix, between, end] = offset.split(span);
    const chain = end !== undefined &&
        /接着|随后|然后|马上|再|又/u.test(between) &&
        !/同时|并行|另|共计|一共|总计|其中|包括|包含|最后/u.test(offset) &&
        (terms.some((word) => end.includes(word)) || (/完成|结束/u.test(end) && /完成|结束/u.test(q)));
    const continuation = /^我?从(?:那时|那一刻|这时|此时)/u.test(prefix) && timed.includes('我');
    const leave = /出门|出发|动身|启程/u.test(q.split(/[，,]/u).at(-1));
    const deadline = /开始|开场|起飞|到达|入场|集合|截止|开演|开考/u.exec(timed)?.[0];
    const journey = /航程|全程|路上|车程|路程|耗时|用时|步行|骑车|开车|打车|走过去/u.test(prefix);
    const origin = /从(.{1,12}?)(?:出门|出发|动身|启程)/u.exec(q)?.[1];
    const travel = leave && journey && deadline && (!origin || prefix.includes('从' + origin));
    const margin = travel &&
        end !== undefined &&
        between.includes(deadline) &&
        /早到|提[前早]/u.test(between) &&
        !/总|已|其[中余]|包含|包括/u.test(offset);
    // A departure can name a destination while the question refers to the event there.
    const destination = /到([^，,。]{2,10})[，,]/u.exec(prefix)?.[1];
    const linkedTrip = travel &&
        destination &&
        timed.includes(destination) &&
        terms.some((word) => timed.includes(word));
    const transit = /^(?:整段|全程|这段)?航程/u.test(prefix) &&
        /轮渡|船|起飞|航班/u.test(timed) &&
        /船|港|飞|抵达/u.test(q);
    const punctual = /^(?:乘车|开车|步行|打车)?(?:需要|要)?提[前早]$/u.test(prefix) &&
        (deadline || /约的时间/u.test(timed)) &&
        /^(?:出门|出发|到|抵达)/u.test(between) &&
        q.includes(between.replace(/[。.]$/u, ''));
    if (!same &&
        !transit &&
        !punctual &&
        !linkedTrip &&
        !(chain && continuation) &&
        !(origin && margin))
        return;
    const reverse = /开始/u.test(q) && /结束|完成|收工|做完/u.test(timed);
    if (reverse) {
        const activity = terms.at(-1);
        if (uncertain ||
            !activity ||
            !timed.includes(activity) ||
            !offset.includes(activity) ||
            end !== undefined ||
            !/^(?:[昨今]天)?(?:上午|下午|晚上)?我/u.test(timed) ||
            !/^(?:我|这次|本次|这段)/u.test(offset) ||
            !/(?:总时长|持续|耗时|历时|用了|花了|用时)(?:是|了|为)?$/u.test(prefix) ||
            /提前|推迟|延[迟长]|休息|间断|中途/u.test(a + b))
            return;
    }
    const earlier = reverse || /提前|提早/u.test(prefix) || travel;
    const later = /延[后迟长]|推迟|顺延/u.test(prefix);
    if (!travel && !reverse && (earlier || later)) {
        const finish = /结束|完成|散场|关闭/u;
        if (finish.test(q) !== finish.test(timed) || (/延长/u.test(prefix) && !finish.test(timed)))
            return;
    }
    if (movement.test(end ?? between))
        return;
    if (end !== undefined && !margin && (!chain || earlier || later))
        return;
    if ((earlier && later) || (leave && !earlier && !/出发|动身|启程/u.test(timed)))
        return;
    const automatic = /自动(?:结束|关闭|停止)/u.test(offset) &&
        /结束|关闭|停止/u.test(q) &&
        /开启|启动|开了|打开|开始|进入/u.test(timed) &&
        /每次|限时|时长/u.test(prefix);
    if (!earlier && !later && !chain && !automatic) {
        if (!/出发|启程|发车|起飞|开船|开始|开场/u.test(timed) ||
            !/到|抵达|结束|完成|散场/u.test(q) ||
            !(journey || /时长|持续|历时/u.test(offset)))
            return;
    }
    return clockShift(start, parts, Boolean(earlier));
}
function clockShift(start, parts, earlier, periodName) {
    const minutes = parts.reduce((x, y) => x + y, 0);
    if (parts.includes(0) || minutes >= 1440)
        return;
    const target = start + (earlier ? -minutes : minutes);
    if (!fitsPeriod(periodName, Math.floor(((target + 1440) % 1440) / 60)))
        return;
    const day = target < 0 ? '前一天' : target >= 1440 ? '次日' : '';
    const sign = earlier ? ' − ' : ' + ';
    return (wallTime(start) +
        sign +
        parts.map((n) => n + '分钟').join(sign) +
        ' = ' +
        day +
        wallTime((target + 1440) % 1440));
}
export function readerStep(q) {
    if (arrival.test(q) && reasoningTask(q) === 'time')
        return '先核对班次和站点。以计划到达时刻为准，早到就减，晚到或延误就加。条件不足就答不知道。';
    if (!/紧挨|紧靠|紧邻|挨着|[左右]邻/u.test(q) || reasoningTask(q) !== 'identity')
        return;
    const side = q.match(/[左右](?:手)?(?:边|侧|邻)/gu);
    if (side?.length !== 1 || /左右|右左|左邻右舍|[左右]邻.{0,3}(?:紧挨|紧靠|紧邻|挨着)/u.test(q))
        return;
    // "Whose left neighbour am I?" asks for the person on my right.
    const inverse = /(?:谁|哪位)的?$/u.test(q.slice(0, q.indexOf(side[0])));
    const step = side[0].startsWith('左') !== inverse ? '向左取前一位' : '向右取后一位';
    return '按所问时刻和视角从左到右排好队列，找到目标，' + step + '。方向或顺序不明就答不知道。';
}
export function crossReading(q, quotes) {
    const kind = reasoningTask(q);
    if (!kind || quotes.length !== 2)
        return;
    const direction = readerStep(q);
    if (kind === 'identity')
        return (direction ??
            '按同一人物的称呼或分工核对姓名。不能唯一确定就答不知道，不要猜。默认用一两句作答。');
    const temporal = kind === 'duration' || kind === 'time';
    if (kind === 'time' && quotes.some((s) => /比.{1,12}[快慢]/u.test(s))) {
        return '先确认记录中时间所用的钟和问题所问的钟。快的钟读数更大，换回慢钟要减掉差值。只采用两条原话中明确对应的时差，条件不足时不要猜。';
    }
    const check = temporal
        ? (timeRelations(q, quotes) ?? timeCheck(q, quotes))
        : quantityBridge(q, quotes);
    if (!check && direction)
        return direction;
    const step = kind === 'duration'
        ? '核对起止时刻是否跨日，按问题决定是否扣除中断时间。'
        : kind === 'time'
            ? '求开始时刻可从结束时刻倒推，求结束时刻要算完连续的各阶段。'
            : quantityStep(q, quotes);
    return ((check ? '若两条指同一事项，可核算：' + check + '。' : step) +
        '只合并同一事件。条件不足或仅有范围时不要猜，答不知道。默认一两句，避免把中间值当答案。');
}
