import { reasoningTask } from '../language/chinese.js';
import { quantityBridge, quantityStep, rateChain, recordedIssue } from './quantity-bridge.js';
import { timeRelations } from './time-relations.js';
import { fitsPeriod, lengthOf, slotClock } from '../language/duration-plan.js';
import { eventDay, normalizeWeekdays } from '../language/event-day.js';
import { exact, matchRow, numeral, positiveInteger } from '../language/exact-number.js';
import { wallTime } from '../language/elapsed-time.js';
import { coherentGroup, sharedClues } from '../retrieval/evidence-pair.js';
import { freeSpace } from './balance-check.js';
import { clockOffsets, countOffsets } from './offset-chain.js';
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
function interval(first, second, next, excluded, shift = 0) {
    if (second + shift >= 1440 || second + shift < 0)
        return;
    const gross = second + shift - first + (next ? 1440 : 0);
    if (gross <= excluded || gross > 1440)
        return;
    const pause = excluded ? ' − ' + excluded + '分钟' : '';
    const offset = shift ? (shift > 0 ? ' + ' : ' − ') + Math.abs(shift) + '分钟' : '';
    return ((next ? '次日' : '') +
        wallTime(second) +
        offset +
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
function clockShift(start, parts, earlier, periodName, weekday, repeat = 1) {
    const minutes = repeat * parts.reduce((x, y) => x + y, 0);
    if (parts.includes(0) || minutes >= 1440)
        return;
    const target = start + (earlier ? -minutes : minutes);
    if (!fitsPeriod(periodName, Math.floor(((target + 1440) % 1440) / 60)))
        return;
    const week = '一二三四五六日';
    const day = weekday
        ? '周' + week[(week.indexOf(weekday) + Math.floor(target / 1440) + 7) % 7]
        : target < 0
            ? '前一天'
            : target >= 1440
                ? '次日'
                : '';
    const sign = earlier ? ' − ' : ' + ';
    const factor = repeat === 1 ? '' : repeat + ' × ';
    return ((weekday ? '周' + weekday : '') +
        wallTime(start) +
        sign +
        parts.map((n) => factor + n + '分钟').join(sign) +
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
// “开演前” names the clock to count back from. Bind the full venue and
// origin, and require the same action at that clock and in the arrival rule.
const beforeStart = /(开始|开[演场课赛考映]|发车|起飞|集合)前/u;
const tripRequest = /^我?去(\p{Script=Han}{2,12}?)[，,]?我?(?:最晚|最迟)几点(?:几分)?从(\p{Script=Han}{1,8})(?:出发|动身|出门)[?？]?$/u;
function matchesTrip(q, start, lead, trip) {
    const request = tripRequest.exec(q);
    const action = beforeStart.exec(lead)?.[1];
    if (!request || !action)
        return false;
    const [, venue, origin] = request;
    const requirement = '(?:(?:要求|规定)我?(?:必须|需要|要)?|我?(?:必须|需要|要))';
    const matches = (line, body) => new RegExp('^' + body + '[。.]?$', 'u').test(line);
    return (matches(start, `${venue}(?:在|于)?(?:${period.source})?${point.source}${action}`) &&
        matches(lead, `${venue}${requirement}在?${action}前${span.source}(?:到场|入场|签到|报到|检票)`) &&
        matches(trip, `我?从${origin}到${venue}[，,]?(?:单程)?(?:路上|车程|坐车|步行|开车|骑车|打车)?(?:需要|要|用时)?${span.source}`));
}
// A departure, arrival and event start are different endpoints. Subtract
// exactly one journey and one required lead, never two alternative routes.
function departure(q, lines) {
    if (!/出发|出门|动身/u.test(q) || !/最迟|最晚|该|得|要/u.test(q))
        return;
    if (lines.some((s) => ambiguous.test(s) || /推迟|延误|往返|返程|至少|最多|次日/u.test(s)))
        return;
    // Two routes to the same destination can be distinguished by an explicit origin.
    if (lines.length === 4) {
        const ask = /去(?:上|听|参加)?(\p{Script=Han}{2,10}?)[，,]?我?(?:最晚|最迟)几点(?:几分)?[得要]?从(\p{Script=Han}{1,8}?)(?:出发|动身|出门)[？?]?$/u.exec(q);
        if (!ask || ambiguous.test(q.replace(/[？?]$/u, '')))
            return;
        const [, event, origin] = ask;
        if (!sharedClues(event, '').some((w) => lines.every((s) => s.includes(w))))
            return;
        const route = exact(`(?:${eventDay.source})?我?从(\\p{Script=Han}{1,8}?)[去到](\\p{Script=Han}{2,10}?)(?:正好|只)?(?:需要|要|用时)${duration}。?`);
        const trips = lines.map((s) => route.exec(s)).filter((m) => !!m);
        const mine = trips.find((m) => m[1] === origin);
        const other = trips.find((m) => m[1] !== origin);
        if (trips.length !== 2 || !mine || !other || mine[2] !== other[2])
            return;
        if (mine[2] !== event && !(event.endsWith('课') && mine[2] === event.slice(0, -1) + '教室'))
            return;
        if (other[1].includes(origin) || origin.includes(other[1]))
            return;
        if (lines.some((s) => !trips.some((m) => m[0] === s) && !s.includes(event)))
            return;
        lines = lines.filter((s) => s !== other[0]);
    }
    const start = lines.filter((s) => s.match(point));
    const lead = lines.filter((s) => /提前|提早/u.test(s) || beforeStart.test(s));
    const trip = lines.filter((s) => /路上|路程|车程|步行|从.+到|走到|开车|骑车|坐车/u.test(s));
    if (start.length !== 1 || lead.length !== 1 || trip.length !== 1 || lead[0] === trip[0])
        return;
    if (beforeStart.test(lead[0]) && !matchesTrip(q, start[0], lead[0], trip[0]))
        return;
    if (!/开始|开[演场课会赛考船车映]|发车|起飞|集合|报到|出发|截止/u.test(start[0]) ||
        /散场|结束|到达|抵达|返程|已含|已算|包括|包含/u.test(start[0] + trip[0]))
        return;
    if (!/入场|到|抵达|签到|报到|检票/u.test(lead[0]) || /提前.{1,7}(?:出发|出门)/u.test(lead[0]))
        return;
    const end = clock(start[0]);
    const minutes = (s) => lengthOf(s.match(span)?.[0] ?? '');
    const early = minutes(lead[0]), travel = minutes(trip[0]);
    if (end === undefined || !early || !travel || end < early + travel)
        return;
    if (lines.join('。').match(span)?.length !== 2 ||
        new Set([...start, ...lead, ...trip]).size !== lines.length)
        return;
    return clockShift(end, [early, travel], true);
}
const time = '((?:' + period.source + ')?' + point.source + ')';
const duration = '(' + span.source + ')';
const stamp = exact('([\\p{Script=Han}A-Z]{1,8}?)(?:显示|记录|记下|读数)(?:的(?:时间|时刻|拍摄时间)?)?(?:是|为)?' +
    time);
const routeRequest = /^((?:上|本|下)?周([一二三四五六日]))(?:出发)?去(\p{Script=Han}{2,10}?),?(?:按计划)?我?(\p{Script=Han}{2,9}?)时?是?(?:周几)?几点(?:几分)?$/u;
// Bind the departure, destination and final action in that order. The
// order in which the three facts were recorded need not be the itinerary.
function itinerary(ask, rows) {
    const trip = routeRequest.exec(ask);
    if (!trip)
        return;
    const [, day, weekday, event, action] = trip;
    const find = matchRow(rows);
    const start = find(day + '我?(?:计划|打算)?' + time + '从(\\p{Script=Han}{1,8})出发去' + event);
    if (!start)
        return;
    const leg = find(`(?:这次|${day})${event}从${start[2]}(?:走|骑|开车|乘车|步行)?到` +
        '(\\p{Script=Han}{1,8}?)(?:单程)?(?:要|需要|用时)' +
        duration);
    if (!leg)
        return;
    const stay = find(`${day}去${event},?我?(?:打算|计划)?到${leg[1]}后` +
        `(?:停留|待满|休息|游览|等待)${duration}(?:就|再|才)${action}`);
    const from = clock(start[1]);
    if (stay && from != null)
        return clockShift(from, [lengthOf(leg[2]) ?? 0, lengthOf(stay[1]) ?? 0], false, undefined, weekday);
}
function nthStart(rank, first, gap, label) {
    const n = positiveInteger(rank), start = clock(first, label), step = lengthOf(gap);
    if (n < 2 || start == null || !step)
        return;
    const end = start + (n - 1) * step;
    if (fitsPeriod(label, Math.floor(end / 60)))
        return `${wallTime(start)} + (${n} − 1) × ${step}分钟 = ${wallTime(end)}`;
}
// An ordinal can be reached by a timetable or by individually recorded delays.
// Never apply the interval at one stop to a service leaving another stop.
function clockSequence(q, rows) {
    const day = q.match(eventDay)?.[0];
    if (!day || day === '周末' || ambiguous.test(q) || /另|假如|暂定|撤回|作废/u.test(q))
        return;
    const find = matchRow(rows);
    const ride = exact(`${day}我在(\\p{Script=Han}{2,10})等的(\\p{Script=Han}{2,8}?)(?:该|应该)?几点(?:几分)?(发车|出发|开船)`).exec(q);
    if (ride) {
        const [, stop, service, action] = ride;
        const rank = find(`${day}我在${stop}等的是从首班算起的第${numeral}[班辆趟艘]${service}`);
        const route = `(?:${stop}${service}${day}|${day}${stop}的?${service})`;
        const first = find(`${route}首班${time}${action}`);
        const rate = `每隔?${duration}发一[班辆趟艘]`;
        const gap = find(`${route}(${period.source})${rate}`);
        if (!rank || !first || !gap)
            return;
        if (rows.length === 4) {
            const other = find(`(\\p{Script=Han}{2,10})${day}(${period.source})的?${service}${rate}`);
            if (!other ||
                other[1].includes(stop) ||
                stop.includes(other[1]) ||
                /这|那|同|该/u.test(other[1]))
                return;
        }
        return nthStart(rank[1], first[1], gap[2], gap[1]);
    }
    const ring = exact(`我?${day}(${period.source})第${numeral}[次遍回](?:听到)?(\\p{Script=Han}{2,10}?)响时?是?几点(?:几分)?`).exec(q);
    if (!ring || positiveInteger(ring[2]) !== rows.length)
        return;
    const [, label, , name] = ring;
    const prefix = day + label + '(?:我的)?';
    const first = find(`${prefix}第[一1][次遍回]${name}(?:是|设在|定在)${time}`);
    const start = first && clock(first[1], label);
    if (start == null)
        return;
    const parts = [];
    for (const row of rows) {
        if (row === first?.input)
            continue;
        const delay = exact(`${prefix}(?:第${numeral}[次遍回]${name}响?|${name}第${numeral}[次遍回]响)后?,?我?又?(?:按了|选了)(?:延后|顺延|推迟)了?${duration}`).exec(row.replace(/头一(?=[次遍回])/u, '第一'));
        if (!delay)
            return;
        const i = positiveInteger(delay[1] ?? delay[2]) - 1;
        if (i < 0 || i >= rows.length - 1 || i in parts)
            return;
        parts[i] = lengthOf(delay[3]) ?? 0;
    }
    return clockShift(start, parts, false, label);
}
// A turn starts after n−1 start-to-start intervals. Finishing a batch
// takes n full durations only when each item immediately replaces the last.
function repeatedTime(request, rows) {
    const session = exact(`按?((?:上|本|下)?周[一二三四五六日]|[昨今明]天)(${period.source})(.+)`).exec(request);
    if (!session)
        return;
    const [, day, label, ask] = session;
    const lookup = matchRow(rows);
    const find = (body) => lookup(day + label + body);
    const turn = /^的?(\p{Script=Han}{2,12}?)(?:的?安排)?,?几点(?:几分)?轮到我(?:开始)?(\p{Script=Han}{0,6})$/u.exec(ask);
    if (turn) {
        const [, event, action] = turn;
        if (!event.endsWith(action))
            return;
        // A fourth statement may be a separate session's start. Keep the
        // statement visible and require its clock to confirm that distinction.
        if (rows.length === 4) {
            const other = lookup(`${day}(${period.source})的?${event}从?${time}开始`);
            const at = other && clock(other[2], other[1]);
            if (at == null || fitsPeriod(label, Math.floor(at / 60)))
                return;
        }
        const rank = find(`的?${event},?我(?:排在?|是|抽到)第${numeral}[个位名]`);
        const first = find(`第[一1][位个名](?:同学|选手|考生|学员)?的?${event}从?${time}开始`);
        const gap = find(`的?${event}(?:连着排|连续安排)?,?每隔${duration}就?轮到下一[位个名]` +
            '(?:,换人的?时间也?算在里面)?');
        if (!rank || !first || !gap)
            return;
        return nthStart(rank[1], first[1], gap[1], label);
    }
    const batch = /^我?开始给?(\p{Script=Han}{2,12}?)(\p{Script=Han})(\p{Script=Han}?),最后一([件台个块张盘盒份批组])\2[好完]时?是?(?:周几)?几点(?:几分)?$/u.exec(ask);
    if (!batch || !day.includes('周'))
        return;
    const [, item, verb, suffix, unit] = batch;
    // A second rate may describe the same noun under a different, explicit
    // qualifier. Never discard a competing rate for this item or an alias.
    if (rows.length === 4) {
        const other = lookup(`(\\p{Script=Han}{2,6})的(\\p{Script=Han}{2,6})每${unit}要${verb}${duration}`);
        if (!other ||
            !item.endsWith(other[2]) ||
            item === other[2] ||
            /[我你他她这那其同该别前后]|备用|原来|之前|刚才/u.test(other[1]) ||
            [...other[1]].some((c) => item.includes(c)))
            return;
    }
    const first = find(`我?从?${time}开始给?第[一1]${unit}${item}${verb}${suffix}`);
    const each = find(`(?:这批)?${item}每${unit}都?要${verb}${duration}才([好满完干熟透])`);
    if (!first || !each)
        return;
    const serial = `(?:依次|逐${unit}|用单(?:槽|台|孔|格|通道)${verb}${suffix}[器机])`;
    const count = find(`要${verb}的${item}(?:一共|总共)${numeral}${unit},我?${serial}` +
        `${verb}${each[2]}一${unit}(?:立刻|马上|立即)换下一${unit}`);
    const n = count && positiveInteger(count[1]), start = clock(first[1], label);
    if (n && n > 1 && start != null)
        return clockShift(start, [lengthOf(each[1]) ?? 0], false, undefined, day.at(-1), n);
}
// Bind both phases by name. A second duration counts only when its start
// is explicitly attached to the end of the first (or vice versa).
function linkedTime(ask, rows) {
    const find = matchRow(rows);
    const pair = /^((?:上|本|下)?周([一二三四五六日]))(深夜|夜里|晚上)?(?:那次|这次)?(\p{Script=Han}{2,10}?)[和与](\p{Script=Han}{2,8}?)(?:全部|都)?(?:跑完|做完|完成|结束)时?,?是?(?:周几)?几点(?:几分)?$/u.exec(ask);
    if (pair && rows.length === 3) {
        const [, day, weekday, label, first, second] = pair;
        if (first.includes(second) || second.includes(first))
            return;
        const begin = find('我?在?' + day + time + '(?:启动|开始)了?(?:这回|这次|那次)?' + first);
        const stage = find(day +
            '(?:夜里|深夜|晚上)?(?:这次|那次)?(\\p{Script=Han}{2,10}?)(?:用时|用了|耗时)' +
            duration);
        const next = find(`(?:这回|这次|那次)?${first}一(?:结束|完成)就(?:自动)?开始${second},?${second}(?:用时|用了|耗时)${duration}`);
        if (!begin || !stage || !next || !first.endsWith(stage[1]) || second.includes(stage[1]))
            return;
        if (first !== stage[1] && !/[这那]次/u.test(stage[0]))
            return;
        const evening = label || /夜里|深夜|晚上/u.test(stage[0]);
        const start = clock(begin[1], evening ? '晚上' : undefined);
        const parts = [lengthOf(stage[2]) ?? 0, lengthOf(next[1]) ?? 0];
        if (start != null)
            return clockShift(start, parts, false, undefined, weekday);
    }
    const prep = exact('((?:上|本|下)?周[一二三四五六日]|[昨今明]天)(' +
        period.source +
        ')?(?:那|这)?[节场次]?(\\p{Script=Han}{2,10}?),?我?(?:最迟|最晚)得?几点(?:几分)?开始准备才能(?:按计划)?进(\\p{Script=Han}{2,6})').exec(ask);
    if (!prep)
        return;
    const [, day, label = '', event, venue] = prep;
    const start = find(day + label + '的?' + event + '(?:排在|定在|从)?' + time + '(开课|开场|开始|开演)');
    if (!start)
        return;
    const lead = find('我?(?:想|要|需要)?在?' + event + start[2] + '前' + duration + '进(?:线上)?' + venue);
    if (!lead)
        return;
    const ready = find(`上?${event}前我?(?:要|得|需要)留${duration}(?:做)?准备,准备好就(?:直接|立刻)?进${venue}`);
    // Only a clearly subsequent activity can be ignored.
    if (rows.length === 4 &&
        !find(event + '结束后我?(?:一般)?花' + duration + '\\p{Script=Han}{2,10}'))
        return;
    const end = clock(start[1], label || undefined);
    if (ready && end != null)
        return clockShift(end, [lengthOf(lead[1]) ?? 0, lengthOf(ready[1]) ?? 0], true);
}
function activeMinutes(ask, rows) {
    const net = exact('([昨今明]天|周[一二三四五六日])(' +
        period.source +
        ')我?(?:在(\\p{Script=Han}{2,8})上)?给(\\p{Script=Han}{2,10}?)([打贴涂装写刷盖])(\\p{Script=Han}{1,5}),?(?:扣掉|扣除|不算)休息(?:时间)?(?:实际)?(?:干|做|用|花|工作)了?(?:多少|几)分钟').exec(ask);
    if (!net)
        return;
    const [, day, label, tool, item, verb, part] = net;
    const find = matchRow(rows);
    const session = day + label, task = '给' + item + verb + part;
    const from = find(session + '我?从?' + time + '开始' + task);
    const to = find('我?' + session + time + '给最后一[张本份件个幅台]' + item + verb + '完了?' + part);
    const pause = find(session + task + '时,我?(?:中途|期间)只停过?[一1]次,休息了?' + duration);
    if (!from || !to || !pause)
        return;
    const start = clock(from[1], label), end = clock(to[1], label), rest = lengthOf(pause[1]);
    if (start == null || end == null || !rest)
        return;
    if (rows.length === 4) {
        const other = tool && find('我?' + day + time + '开始往' + tool + '里(?:导入?|拷贝|上传)' + item);
        const at = other ? clock(other[1], label) : undefined;
        if (at == null || at >= start)
            return;
    }
    return interval(start, end, false, rest);
}
// A net duration needs either two endpoints and one uninterrupted pause,
// or a stated total and two separately identified deductions. Match the
// activity in every record, independent of how the records were sorted.
function netMinutes(q, rows) {
    if (!/(?:扣除|扣掉|除去|不算).+?(?:多少|几)分钟$/u.test(q) ||
        /平均|每|还剩|比|大约|最多|至少|预计|分别/u.test(q) ||
        rows.some((s) => /预计|计划|原定|每|分别|重复|合并|已扣|另扣|约[零一二两三四五六七八九十\d]/u.test(s)))
        return;
    const topic = sharedClues(q, '').find((w) => !/时间|中间|期间|用了|计费|当月|这个|个月|开[始场]|实际|上午|下午|晚上/u.test(w) &&
        rows.every((s) => s.includes(w)));
    if (!topic)
        return;
    const times = rows.map((s) => s.match(span) ?? []);
    if (times.every((t) => t.length === 1) && /[两二2]次/u.test(q) && /券|抵扣|减免/u.test(q)) {
        const total = rows.findIndex((s) => /一共|总共|合计|总计|总时长/u.test(s));
        const cuts = rows.filter((_, i) => i !== total);
        const month = q.match(/(?:这个?|本|上个?)月/u)?.[0];
        if (total < 0 ||
            !month ||
            !rows.every((s) => s.includes(month)) ||
            /抵|减免|扣|已计费/u.test(rows[total]) ||
            !cuts.every((s) => /(?:抵[扣掉]?|减免|扣除)了?/u.test(s) &&
                !/总共|合计|共计|一共|累计|退|未用|最多|可抵|能抵/u.test(s)) ||
            cuts.filter((s) => /另一次|第二次/u.test(s)).length !== 1 ||
            cuts.filter((s) => /有一次|第一次/u.test(s)).length !== 1)
            return;
        const [whole, ...deductions] = [times[total], ...times.filter((_, i) => i !== total)].map((t) => lengthOf(t[0]) ?? 0);
        const net = whole - deductions[0] - deductions[1];
        if (net >= 0 && !deductions.includes(0))
            return whole + ' − ' + deductions.sort((a, b) => b - a).join(' − ') + ' = ' + net + '分钟';
        return;
    }
    const start = rows.find((s) => /开始/u.test(s)), stop = rows.find((s) => /一直.{0,12}到|结束|完毕/u.test(s));
    const pause = rows.findIndex((s) => /只(?:停|歇|休息)了?[一1]次/u.test(s));
    if (!start ||
        !stop ||
        pause < 0 ||
        new Set([start, stop, rows[pause]]).size !== 3 ||
        !times.every((t, i) => t.length === (i === pause ? 1 : 0)) ||
        !sharedClues(q.split(/扣除|扣掉|除去|不算/u)[1].split(/[，,的]/u)[0], '').some((w) => w !== topic && rows[pause].includes(w)))
        return;
    const day = q.match(eventDay)?.[0], label = q.match(period)?.[0];
    if (!day ||
        !label ||
        !rows.every((s) => s.includes(day)) ||
        !start.includes(label) ||
        !stop.includes(label))
        return;
    const a = clock(start, label), b = clock(stop, label), rest = lengthOf(times[pause][0]);
    if (a != null && b != null && rest && a < b)
        return interval(a, b, false, rest);
}
// Bind a timed operation to an immediate transfer. The final step must
// name the same destination, item and endpoint, even when the rows are shuffled.
function consecutiveTime(q, rows) {
    const request = exact(`我?(${eventDay.source})(\\p{Script=Han}{2,10}?)是?(${period.source})?几点(?:几分)?(\\p{Script=Han}{2,6}?)的?`).exec(q);
    if (!request)
        return;
    if (rows.some((s) => /共|总计|累计|合计|同时|并行|另|至少|最多|计划|预计|原定|中断/u.test(s)))
        return;
    const [, day, item, label, end] = request;
    const find = matchRow(rows);
    const begin = find(`我?${day}${time}开始给${item}(?:进行|做)?(\\p{Script=Han}{2,8})`);
    if (!begin)
        return;
    const phase = begin[2].replace('最后一次', '最后');
    const move = '(?:送进|放进|移入|转入|送到)';
    const handover = find(`${day}${item}${phase}了?${duration},一(?:结束|完成)我?就(${move}|开始|进入)(\\p{Script=Han}{2,6}?)了?`);
    if (!handover)
        return;
    const place = handover[3];
    const step = /开始|进入/u.test(handover[2])
        ? `${place}(?:用时|用了|耗时)`
        : `在${place}里?\\p{Script=Han}{1,3}了`;
    const finish = find(`${day}${item}${step}${duration}就${end}了?`);
    if (!finish)
        return;
    if (rows.length === 4) {
        const other = find(`我?${day}${time}把(\\p{Script=Han}{2,8}?)${move}了?${place}了?`);
        if (!other || [...other[2]].some((c) => item.includes(c)) || /[这那它其]/u.test(other[2]))
            return;
    }
    const start = clock(begin[1]);
    if (start != null)
        return clockShift(start, [lengthOf(handover[1]) ?? 0, lengthOf(finish[1]) ?? 0], false, label);
}
// A ticket supplies a planned departure, never the actual wait on its own.
function departureWait(q, rows) {
    const request = /^去(\p{Script=Han}{2,8})那天,?从我到(\p{Script=Han}{1,8})到(开[船车]|发车)(?:一共|总共)?等了(?:多少|几)分钟$/u.exec(q);
    if (!request)
        return;
    const [, destination, stop, action] = request;
    const vehicle = action[1];
    const find = matchRow(rows);
    const day = `那天我${time}就?到了${stop}`;
    const arrival = find(`去${destination}${day}`);
    const ticket = find(`我?去${destination}的${vehicle}票上(?:写着|写的是)${time}整?${action}`);
    const change = find(`去${destination}那[趟班]${vehicle}比(?:票面|原定)时间([早晚])了?${duration}[才就]?${action[0]}${vehicle}?`);
    if (!arrival || !ticket || !change)
        return;
    if (rows.length === 4 && !find(`从${destination}回来${day}`))
        return;
    const start = clock(arrival[1]), planned = clock(ticket[1]), delta = lengthOf(change[2]);
    if (start != null && planned != null && delta)
        return interval(start, planned, false, 0, change[1] === '早' ? -delta : delta);
}
// The second operation starts a known time after the first. Subtract only
// a complete run, never a selected phase or an interrupted interval.
function remainingRun(q, rows) {
    const request = exact(`((?:${eventDay.source})(?:${period.source})?)(\\p{Script=Han}{2,10}?)(?:停下|结束|完成)(?:的时候|时),?(\\p{Script=Han}{2,10}?)还要?再?(?:运行|运转|工作)(?:多少|几)分钟`).exec(q);
    if (!request || ambiguous.test(q))
        return;
    const [, day, second, first] = request;
    if (first.includes(second) || second.includes(first) || day === '周末')
        return;
    const find = matchRow(rows);
    const run = '(?:运行|运转|工作)';
    const whole = find(`${day}${first}(?:按定时)?连续${run}了?${duration}`);
    const lag = find(`${day}${first}(?:开|${run})了${duration}后,?我?才?(?:启动|开启)了?${second}`);
    const other = find(`${day}${second}(?:用的是\\p{Script=Han}{2,6},)?(?:全程|连续${run}了?)${duration}`);
    const total = whole && lengthOf(whole[1]), delay = lag && lengthOf(lag[1]), runtime = other && lengthOf(other[1]);
    if (total && delay && runtime && total > delay + runtime)
        return `${total} − ${delay} − ${runtime} = ${total - delay - runtime}分钟`;
}
function sessionTime(q, quotes) {
    if (quotes.some((s) => ambiguous.test(s.replace(/千米/gu, '公里'))))
        return;
    const all = [q, ...quotes].map((s) => normalizeWeekdays(s).replace(/[。?]$/u, ''));
    if (/响|等的/u.test(q) && q.includes('几点')) {
        const sequence = clockSequence(all[0], all.slice(1));
        if (sequence)
            return sequence;
    }
    if (q.includes('等了') || quotes.some((s) => /一(?:结束|完成)我?就/u.test(s))) {
        const check = q.includes('等了') ? departureWait : consecutiveTime;
        const total = check(all[0], all.slice(1));
        if (total)
            return total;
    }
    if (/开始准备|[和与].{2,12}(?:跑完|做完|完成|结束)/u.test(q)) {
        const linked = linkedTime(all[0], all.slice(1));
        if (linked)
            return linked;
    }
    if (/给.+(?:扣掉|扣除|不算)休息/u.test(q)) {
        const net = activeMinutes(all[0], all.slice(1));
        if (net)
            return net;
    }
    if (/轮到我|最后一/u.test(q)) {
        const repeated = repeatedTime(all[0], all.slice(1));
        if (repeated)
            return repeated;
    }
    if (quotes.length !== 3)
        return;
    if (/还要?再?(?:运行|运转|工作)/u.test(q)) {
        const remaining = remainingRun(all[0], all.slice(1));
        if (remaining)
            return remaining;
    }
    const netResult = netMinutes(all[0], all.slice(1));
    if (netResult)
        return netResult;
    const journey = itinerary(all[0], all.slice(1));
    if (journey)
        return journey;
    const pace = /^(?:扣除|扣掉|不算)休息,?/u;
    const netPace = pace.test(all[0]) && all[0].includes('平均每');
    if (netPace)
        all[0] = all[0].replace(pace, '');
    const day = all[0].match(eventDay)?.[0];
    if (!day || !all.every((s) => s.startsWith(day) && s.match(eventDay)?.length === 1))
        return;
    const [ask, ...rows] = all.map((s) => s.slice(day.length));
    const find = matchRow(rows);
    if (netPace) {
        const request = /^(\p{Script=Han}{2,8}?)我?平均每(千米|公里|圈|趟)(?:走|跑|用|花|骑)了?(?:多少|几)分钟$/u.exec(ask);
        if (!request)
            return;
        const [, activity, unit] = request;
        const elapsed = find(activity +
            '(?:从出发到(?:走完|跑完|骑完)全程)?,?连休息在内(?:一共|总共)?(?:用|花)了' +
            duration);
        const distance = find('我?' + activity + '全程(?:走|跑|骑)了' + numeral + unit);
        const pause = find(activity + '我?(?:中途|期间|中间)只?(?:歇|休息)了?' + numeral + '次,每次' + duration);
        if (!elapsed || !distance || !pause)
            return;
        const minutes = lengthOf(elapsed[1]), breaks = positiveInteger(pause[1]), each = lengthOf(pause[2]), count = positiveInteger(distance[1]);
        if (!minutes || !breaks || !each || !count)
            return;
        const active = minutes - breaks * each;
        if (active > 0 && !(active % count))
            return `(${minutes} − ${breaks} × ${each}) ÷ ${count} = ${active / count}分钟/${unit}`;
        return;
    }
    // A named remainder requires a closed interval and a statement that all
    // of the other time was spent on the requested component.
    const remainder = find('([这那]?[场次节段]?\\p{Script=Han}{2,10}?)(?:开头|中间|期间)(?:放|用|花|播)了' +
        duration +
        '\\p{Script=Han}{1,6},(?:其余|剩余)时间(?:全|都)是(\\p{Script=Han}{2,8})');
    if (remainder) {
        const [, topic, part, target] = remainder;
        const name = topic.replace(/^[这那][场次节段]/u, '');
        const request = exact(`我?(?:在${name}(?:院|厅|馆|场)?(?:看|听|参加)的|(?:${topic}|${name})的?)${target}有?(?:多少|几)分钟`);
        if (!request.test(ask) || /另|其他|不同|[不没未]|除去/u.test(ask + topic))
            return;
        const from = find('(?:我(?:看|听|参加)的)?' + topic + '从' + time + '开始(\\p{Script=Han}{0,6})');
        if (!from)
            return;
        const to = find(topic + '到' + time + from[2] + '结束');
        const start = clock(from[1]), end = to && clock(to[1]), excluded = lengthOf(part);
        if (start != null && end != null && excluded)
            return interval(start, end, false, excluded);
        return;
    }
    const net = /^我?(\p{Script=Han}{2,12}?),?(?:扣掉|扣除|不算)休息(?:时间)?后?(?:一共|总共|共|实际)?(\p{Script=Han}{1,6}?)了?(?:多少|几)分钟$/u.exec(ask);
    if (net && net[1].startsWith(net[2])) {
        const topic = net[1];
        const from = find(`我?${time}开始${topic}`);
        const to = find(`我?${time}结束了?${topic}`);
        const pause = find(`${topic}(?:期间|中间)我?只?(?:歇|休息)了?${numeral}次,每次(${span.source})`);
        if (!from || !to || !pause)
            return;
        const start = clock(from[1]), end = clock(to[1]);
        const excluded = positiveInteger(pause[1]) * (lengthOf(pause[2]) ?? 0);
        if (excluded && start != null && end != null)
            return interval(start, end, false, excluded);
    }
    const course = /^((?:凌晨|早上|上午|中午|下午|傍晚|晚上)?的?)(\p{Script=Han}{2,12}?)(?:全部|都)?(?:上完|下课|结束)是?几点(?:几分)?$/u.exec(ask);
    if (!course)
        return;
    const [, prefix, topic] = course;
    const title = prefix + topic;
    const from = find(`${title}从?${time}(?:开始|开课)`);
    const slots = find(`${title}(?:分|共|一共)有?${numeral}节,每节(${span.source})`);
    if (!from || !slots)
        return;
    const count = positiveInteger(slots[1]);
    if (count < 2)
        return;
    // For three or more sessions a single reported break does not imply
    // that every gap has that duration.
    const pair = count === 2 ? `(?:[两二2]节${topic}之间|${topic}每两节之间)` : `${topic}每两节之间`;
    const gap = find(`${pair}休息(${span.source})`);
    const start = clock(from[1], prefix.match(period)?.[0]);
    if (!gap || start == null)
        return;
    return clockShift(start, [count * (lengthOf(slots[2]) ?? 0), (count - 1) * (lengthOf(gap[1]) ?? 0)], false);
}
// Count sheets per complete copy. Odd pages need explicit separate starts;
// covers are extra sheets only when they were excluded from the page count.
function printRun(q, lines) {
    if (lines.some((s) => ambiguous.test(s)))
        return;
    const [ask, ...rows] = [q, ...lines].map((s) => s.normalize('NFKC').replace(/[。?]$/u, ''));
    const request = /^(?:照我设好的打印方式,)?把?(?:这次|本次)?(\p{Script=Han}{2,8})的(\p{Script=Han}{2,6}?)(?:打齐|全部印好)?,?(连封面在内)?(?:总共|一共)?要?用?(?:多少|几)张纸$/u.exec(ask);
    if (!request)
        return;
    const [, event, item, cover] = request;
    const find = matchRow(rows);
    const topic = '(?:这次|本次)?' + event + '的?' + item;
    let pages, copies;
    if (cover) {
        if (rows.length !== 3 || !find(topic + '每份除了正文,还要单独加[一1]张纸做封面'))
            return;
        pages = find(topic + '正文每份' + numeral + '页,每面印[一1]页,双面打印,每份都?另起[一1]张纸');
        copies = find('我?(?:这次|本次)?要给' + event + '班?印' + numeral + '份' + item);
    }
    else {
        if (rows.length === 4) {
            const other = find(event + '的(\\p{Script=Han}{2,6})每份只?排了' + numeral + '页');
            if (!other ||
                [...other[1]].some((c) => item.includes(c)) ||
                /这|那|其|另|正文|封面/u.test(other[1]))
                return;
        }
        if (!find('(?:我给)?' + topic + '(?:设的是|采用)?双面打印,每张纸(?:刚好)?印[两二2]页'))
            return;
        pages = find(topic + '(?:我?(?:最后)?排成了?)?每份' + numeral + '页');
        copies = find(`(?:参加)?(?:这次|本次)?${event}的?(?:有|一共)${numeral}个?人,每人都?要[一1]份纸质${item}`);
    }
    const n = pages && positiveInteger(pages[1]), count = copies && positiveInteger(copies[1]);
    if (!n || !count || (!cover && n % 2))
        return;
    const per = Math.ceil(n / 2) + (cover ? 1 : 0);
    const layout = cover ? '双面另加封面' : '双面';
    return `每份${n}页${layout}，${per} × ${count} = ${per * count}张`;
}
export function groupCheck(q, lines) {
    const kind = reasoningTask(q);
    if (!kind || kind === 'identity' || !coherentGroup(q, lines))
        return;
    if (lines.some((s) => s.includes('比'))) {
        const offsets = kind === 'time'
            ? clockOffsets(q, lines, stamp)
            : kind === 'quantity' && countOffsets(q, lines);
        if (offsets)
            return offsets;
    }
    if (kind === 'quantity' && /[KMGT]i?B/u.test(q))
        return freeSpace(q, lines);
    if (kind === 'quantity' && /张纸/u.test(q)) {
        const sheets = printRun(q, lines);
        if (sheets)
            return sheets;
    }
    if (kind === 'duration')
        return sessionTime(q, lines);
    if (kind === 'time') {
        const result = sessionTime(q, lines);
        if (result)
            return result;
    }
    const terms = sharedClues(q, '');
    if (!lines.every((s) => terms.some((w) => s.includes(w))))
        return;
    if (kind === 'time')
        return departure(q, lines);
    if (kind === 'quantity')
        return rateChain(q, lines, terms);
}
// Recheck the full item or journey, including other uses of the same anchor.
export function exactCalculation(q, lines) {
    if (lines.length === 2)
        return recordedIssue(q, lines);
    if (lines.length !== 3)
        return;
    const venue = tripRequest.exec(q)?.[1];
    const route = routeRequest.exec(normalizeWeekdays(q).replace(/\?$/u, ''))?.[3];
    const anchor = route ?? (venue && lines.some((s) => beforeStart.test(s)) ? venue : undefined);
    if (anchor) {
        const equation = groupCheck(q, lines);
        if (equation)
            return { anchor, equation };
    }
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
    if (check)
        return ('若两条指同一事项，可核算：' +
            check +
            '。核对原话后直接回答结果，避免把中间值当答案。条件不符时不要套用。');
    return (step + '只合并同一事件。条件不足或仅有范围时不要猜，答不知道。默认一两句，避免把中间值当答案。');
}
