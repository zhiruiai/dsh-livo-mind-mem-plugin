import { contentWords, reasoningTask } from '../language/chinese.js';
import { eventDay, normalizeWeekdays } from '../language/event-day.js';
import { quotedDialogueSource, safeSource } from '../memory/extraction.js';
import { terms } from '../memory/lexical-score.js';
// Compare whole, authorized statements. Dates are constraints, not topic
// matches. A fragment shared only by the records can identify a role or object
// that the user did not name in the question.
const common = /[\d零〇一二两三四五六七八九十百千万我你他的了]|开始|结束|完成|一起|实际|多久|多少|几[点分个]|后来|今天|昨天|上次|这次|那次|这批|那批|之后|以后|在周|下那|现在|上午|早上|中午|下午|晚上|时间|小时|分钟|厘米|公斤|千克|毫升|共用|合计|总共|还有|还剩|谁|请问|哪位|那些|这些|自己|这场|活动/u;
const revision = /记错|说错|更正|纠正|撤销|收回|作废|取消|改[成为到]|调整[为到]|更新为|替换|忘掉|别用|不再/u;
// A conditional grace period describes a deadline, not a cancellation.
// Require the whole clause so an actual withdrawal later in the note wins.
function amendment(s) {
    return (revision.test(s) &&
        revision.test(s.replace(/(?:迟到|超时|超过)[零一二两三四五六七八九十百\d]+(?:分钟|小时)(?:后|就|则)?不再保留(?=[。，,.]|$)/gu, '')));
}
const duration = /分钟|小时|刻钟/u;
const clock = /\d{1,2}[:：]\d\d|[\d零一二两三四五六七八九十][点时]/u;
const measure = /[\d零一二两三四五六七八九十百千万](?:毫|厘|千|公)?[元块张次件双片人支本条袋包份克米斤升只枚颗个箱盒套杯瓶页组捆盘段卷]/u;
const countedItem = new RegExp(measure.source + '(\\p{Script=Han}{1,10})(?=[。,.，！!]|$)', 'u');
const fraction = /(?:[零一二两三四五六七八九十百\d]+分之[零一二两三四五六七八九十百\d]+|\d+(?:\.\d+)?[%％]|一半|半数)/u;
const multiplier = /[零一二两三四五六七八九十百\d]倍/u;
const quantified = (s) => measure.test(s) || fraction.test(s) || multiplier.test(s);
const change = /扣[了除掉下]|减|退|优惠|补|换|用掉|用了|领走|拿走|消耗|损耗|挑出|剔除|淘汰|破损|不合格|送[出走给]|发[出放]|分[给掉发]|剩|卖|花掉|支出/u;
const rate = /每|单价/u;
const anotherEvent = /另一个|另一[场组队期]|隔壁/u;
// A neighbour receiving some of this stock is not a second stock owner.
const otherStock = (s) => anotherEvent.test(s.replace(/(?<=送给|分给|交给)隔壁/gu, ''));
const otherPerson = /(?<![其吉])他|她|朋友|同事|别人|其他人/u;
const past = /[去前]年|上个?月|上一?(?:学期|[期届场轮季])|上周(?![一二三四五六日天末])/u;
// Codes are atomic. A shared numeric suffix (or the word 号柜 alone)
// cannot link two different orders, routes or storage locations.
const code = /(?<![\w.夜-])(?:[A-Z]{1,6}-?\d{1,8}[A-Z]?|夜?\d{1,5}路|[1-9]\d{0,4}号(?:柜|楼|门|线|车|箱|桌|仓|站|机|座|树))(?![\w-])/gu;
export const codes = (s) => new Set(s.match(code));
function describe(text) {
    const normalized = normalizeWeekdays(text);
    const days = new Set(normalized.match(eventDay)?.map((d) => d
        .replace(/^本周/u, '周')
        .replace(/[早晚]$/u, '天')
        .replace(/号$/u, '日')));
    const words = [...terms(normalized.replace(eventDay, ' '))].filter((w) => !common.test(w));
    const shift = /上午|早上|早晨|早班|[昨今明前后]早/u.test(text)
        ? 'am'
        : /晚上|晚班|[昨今明前后]晚/u.test(text)
            ? 'evening'
            : /傍晚/u.test(text)
                ? 'dusk'
                : /下午/u.test(text)
                    ? 'pm'
                    : /中午|正午/u.test(text)
                        ? 'noon'
                        : undefined;
    const titles = text.match(/《[^《》]+》/gu);
    return { text, words, days, shift, titles };
}
export function sharedClues(anchor, question) {
    return describe(anchor).words.filter((word) => word.length >= 2 &&
        !/[只过是在就和那这都又也说还给有让为把被跟到]/u.test(word) &&
        !/时候|其余|那天|已经|目前|最后|最初|准备|需要|决定|地方|实际|其中|今天|当时|前者|后者/u.test(word) &&
        !question.includes(word));
}
// An unbound change can invalidate the chain. A report of the effects of
// another change needs its own earlier subject, disjoint from this chain.
export function separateChange(row, rows, chain) {
    const effect = /^改[为成]\p{Script=Han}{1,12}?(?:以|之)后[，,]?(.{4,80})$/u.exec(row.value)?.[1];
    if (!effect ||
        revision.test(row.value.slice(2)) ||
        /不算|失效|有误|假如|听说|可能|大概|转述|不要|禁止|请你/u.test(row.value) ||
        !statement(row.value) ||
        !/省了|节省|缩短|减少|增加|降低|提高|快了|慢了/u.test(effect) ||
        /更换|换成|换到|前面|上[一那]条/u.test(effect))
        return false;
    const clues = sharedClues(row.value, '').filter((w) => !/改成|改为|以后|之后|比原|原先|照旧|省了|节省|缩短|减少|增加|降低|提高|快了|慢了/u.test(w));
    return (!clues.some((w) => chain.some((s) => s.includes(w))) &&
        clues.some((w) => effect.includes(w) &&
            rows.some((r) => r.at < row.at && r.value.includes(w) && statement(r.value))));
}
// A role or an object mentioned in exactly one other account is a useful
// second hop. Avoid generalizing a common clue to many unrelated accounts.
export function distinctLinks(words, sources) {
    const matches = new Set();
    for (const word of words) {
        let match;
        for (const s of sources) {
            if (!s.includes(word))
                continue;
            if (match) {
                match = undefined;
                break;
            }
            match = s;
        }
        if (match)
            matches.add(match);
    }
    return matches;
}
export const corrected = (s) => amendment(s) || /撤回|失效|换成|改由|有误/u.test(s);
// Check the whole archive. A unique alias cannot override a conflicting
// name, and a correction can identify the answer without naming the bridge.
export function connectedChain(question, rows, visible) {
    if (rows.length !== 3 || !coherentGroup(question, rows))
        return false;
    const identifiers = (s) => [
        ...codes(s),
        ...(s.replace(code, ' ').match(/\d{3,}/gu) ?? []),
    ];
    const hasId = (s, id) => s.includes(id) && identifiers(s).includes(id);
    const corrections = visible.filter(corrected);
    return rows.every((row, i) => {
        // Keep an identifier's suffix out of adjacent word pairs (e.g. 号 + 号码).
        const words = sharedClues(row.replace(code, ' ').replace(/\d+号/gu, ' '), '');
        words.push(...(row.match(/《[^《》]{2,24}》/gu) ?? []));
        const ids = identifiers(row);
        if (corrections.some((s) => overlap(words, s) || ids.some((id) => hasId(s, id))))
            return false;
        if (i === 2)
            return true;
        const next = rows[i + 1];
        // Count a title or a contiguous name once. A different record mentioning
        // only part of it is not an alias, but independent aliases still compete.
        const links = [];
        for (const word of words) {
            if (question.includes(word) || !next.includes(word))
                continue;
            const prev = links.at(-1);
            const joined = prev && word.length === 2 && prev.endsWith(word[0]) && prev + word[1];
            if (joined && row.includes(joined) && next.includes(joined))
                links[links.length - 1] = joined;
            else
                links.push(word);
        }
        const names = links.filter((w) => !links.some((full) => full !== w && full.includes(w)));
        const keys = ids.filter((id) => !question.includes(id) && hasId(next, id));
        return ((names.length > 0 || keys.length > 0) &&
            visible.filter((s) => overlap(names, s) || keys.some((id) => hasId(s, id))).length === 2);
    });
}
function overlap(words, text) {
    let hits = 0;
    for (const w of words)
        if (text.includes(w))
            hits++;
    return hits;
}
export function coherentGroup(question, lines) {
    return (lines.length >= 3 &&
        lines.length <= 4 &&
        sameEvent([question, ...lines]) &&
        lines.every((s) => (statement(s) ||
            (question.includes('退') && retainedFee(s)) ||
            (fraction.test(s) &&
                statement(s.replace(/没(?:有)?(?:卖|用|送|发)(?:出|掉)?的(?=都|全|留)/u, '余下的')))) &&
            !corrected(s)));
}
// Parallel questions may repeat the interrogative instead of listing
// field names. Require two independent clues to identify exactly the same
// set of records, without using rank to resolve a competing group.
function parallelTopic(q, rows) {
    const asks = q
        .split(/[，,、]/u)
        .filter((s) => /什么|哪|几|怎么|多少|多[宽长高重]|是否|怎样/u.test(s));
    if (asks.length < 2)
        return;
    const clues = sharedClues(q, '').filter((w) => !/[几哪怎什么多]|现在|最终|最后|颜色|多少/u.test(w));
    let match;
    const groups = new Map();
    for (const word of clues) {
        const ids = rows.flatMap((r, i) => (r.value.includes(word) ? [i] : []));
        if (ids.length < 2 || ids.length > 4)
            continue;
        const key = ids.join(',');
        const first = groups.get(key);
        if (!first) {
            groups.set(key, word);
            continue;
        }
        if (q.indexOf(word) < q.indexOf(first) + first.length)
            continue;
        // A field may be repeated in only a subset of the item's revisions.
        if (match && ids.every((i) => match.ids.includes(i)))
            continue;
        if (match && !match.ids.every((i) => ids.includes(i)))
            return;
        match = { ids, parts: [first, word] };
    }
    // Two fields can co-occur in an early version and both disappear in a
    // later edit. They cannot identify the object without its subject.
    if (match && match.parts.some((w) => asks[0].includes(w)))
        return { parts: match.parts, subject: q, fields: [] };
}
function listedTopic(q) {
    const head = q.replace(/(?:现在|目前|最后|最终)?(?:分别|各自|各)?(?:都是|是|为)?(?:什么|怎样|多少|哪种|怎么(?:选|点|挑|配|安排|设置|定))(?:呢|来着)?[？?。]?$/u, '');
    if (head === q)
        return;
    const fields = head.split(/[、和与及]/u);
    if (fields.length < 2 || fields.length > 4)
        return;
    const first = fields[0].match(/^(.{2,40})(?:[，,的])([\p{Script=Han}]{2,5})$/u) ??
        fields[0].match(/^(.{2,40})([\p{Script=Han}]{2})$/u);
    if (!first)
        return;
    fields[0] = first[2];
    if (new Set(fields).size !== fields.length ||
        fields.some((f) => !/^[\p{Script=Han}]{2,5}$/u.test(f) || /[我他她谁哪是要]/u.test(f)))
        return;
    const subject = first[1].replace(/^请问[，,]?/u, '');
    const parts = subject
        .split(/现在|目前|最终|最后|最新|确认|确定|选定|挑选|[在的把给点挑选要喝买订]/u)
        .filter((a) => a.length >= 2 && a.length <= 20 && !common.test(a));
    if (!parts.length || parts.length > 3)
        return;
    return { parts, subject, fields };
}
// For a multi-field question, an update is a dependency on the preceding
// version. Resolve the subject independently of the requested field names,
// then walk its history, never the embedding shortlist or the latest field.
export function attributeSeries(q, rows) {
    if (q.length > 96 ||
        !safeSource(q) ||
        /原话|如果|假设|之前|当时|最初|曾经|为什么|对比|比较|分别说/u.test(q))
        return;
    const request = parallelTopic(q, rows) ?? listedTopic(q);
    if (!request)
        return;
    const { parts, subject, fields } = request;
    const anchors = [...new Set([parts[0], parts.at(-1)])];
    const topic = anchors.at(-1);
    const mentions = rows.filter((r) => r.value.includes(topic) && r.value.trim() !== q.trim());
    const evidence = mentions
        .filter((r) => parts.every((p) => r.value.includes(p)))
        .sort((a, b) => a.at - b.at);
    const carry = /沿用|照旧|不变|保持|还是原|[按照用跟]原|其[他余]同前/u;
    const update = /改[为成到用短长]|换[成为用回种了]|调整[成为到]|变为|改了|只改|[增减添]加|[加减]了|加[宽长高]/u;
    const changed = (s) => carry.test(s) || update.test(s);
    if (!mentions.some((r) => changed(r.value)))
        return;
    if (evidence.length < 2 || evidence.length > 4 || evidence.length !== mentions.length)
        return null;
    const lines = evidence.map((r) => r.value);
    const since = evidence[0].at;
    // A bare item name cannot bind another person's preference to the owner.
    // Reject competing subjects rather than using their relative recency.
    if (anchors.length === 1 &&
        lines.some((line) => {
            const prefix = line
                .slice(0, line.indexOf(topic))
                .replace(/^(?:最初|一开始|原来|后来|现在|最后|最终|以前|最早)/u, '');
            return ((subject.startsWith('我') && !prefix.startsWith('我')) ||
                !/^(?:我(?:的|们的|把|选的|买的|订的)?)?$/u.test(prefix));
        }))
        return null;
    if (!sameEvent([q, ...lines]) ||
        new Set(lines).size !== lines.length ||
        evidence.some(({ at, value }, i) => !Number.isSafeInteger(at) ||
            (i > 0 && evidence[i - 1].at === at) ||
            !statement(value) ||
            anotherEvent.test(value) ||
            /纠正|说错|记错|撤[回销]|作废|不算|取消|失效|有误|暂定|不确定|可能|假如|不再|未定|别用|没改|没换|没有改|没有换|不要|请你|转发|转述/u.test(value)) ||
        rows.some((r) => r.at >= since &&
            !evidence.includes(r) &&
            r.value.trim() !== q.trim() &&
            ((/^(?:刚才|之前|前面|上面|其实|后来|最后|再)?(?:那条|这条|说的|那次)?(?:说错|记错|撤回|取消|作废|不算|更正|改[用为成]|换成)/u.test(r.value) &&
                !separateChange(r, rows, [q, ...lines])) ||
                (changed(r.value) && fields.some((f) => r.value.includes(f))))))
        return null;
    // A continuation without its base cannot supply any inherited value.
    if (carry.test(lines[0]) || !lines.slice(1).some(changed))
        return null;
    // A rollback to the original version cannot be resolved from revisions
    // alone. Let the linked search try to recover the differently named base.
    if (update.test(lines[0]) &&
        lines.slice(1).some((s) => /(?:换回|改回|恢复到?)(?:最初|原来|第一版)/u.test(s)))
        return;
    return { anchors, includeSince: since, evidence };
}
function eventKeys(text) {
    return new Set([...text.matchAll(/(?=(\p{Script=Han}{4}))/gu)]
        .map((m) => m[1])
        .filter((s) => !common.test(s) && !/[这那你它从到用在按把第总个几哪前后天年月日次点分]/u.test(s)));
}
// Two relative deadlines may mention a milestone absent from the question.
// Follow it back only when there is exactly one independent dated record.
function dateOrigin(q, pair, rows) {
    const date = /\d{1,2}月\d{1,2}[日号]/u;
    if (!pair.every((r) => r.value.length <= 120 && !date.test(r.value) && /[前后].{0,8}[天日]/u.test(r.value)))
        return;
    let match;
    for (const r of pair)
        for (const key of eventKeys(r.value)) {
            if (q.includes(key) || /日期|自然|工作|星期|提前|推迟|规定/u.test(key))
                continue;
            const other = rows.filter((x) => !pair.includes(x) && x.value.includes(key));
            if (!other.some((x) => date.test(x.value)))
                continue;
            if (other.length !== 1 || (match && match.row !== other[0]))
                return;
            match = { key, row: other[0] };
        }
    return match;
}
// A replacement count only supersedes the original count. Keep the
// original unit price and the settlement in the reader's evidence.
function orderRevision(q, lines) {
    if (lines.length !== 3 || !/订单/u.test(q) || !/多少[钱元]/u.test(q))
        return;
    const [order, update, payment] = lines;
    const change = update.match(/订单(?:数量)?(?:改成|改为|调整为)了?[一二两三四五六七八九十百\d]+([盒箱袋件份套本瓶包])(?=[，,。])/u);
    if (change &&
        /下单|订购|购买/u.test(order) &&
        new RegExp('[一二两三四五六七八九十百\\d]' + change[1], 'u').test(order) &&
        order.includes('每' + change[1]) &&
        order.includes('元') &&
        /(?:单价|标价|价格)(?:没变|不变)/u.test(update) &&
        /结算|实付|付款/u.test(payment) &&
        !lines.some((s) => /假如|打算|准备|计划|想要|另外一单|未改|没改|不改|请|预计/u.test(s)))
        return change[0];
}
const cadence = /每(?:隔|过)?[一二两三四五六七八九十百\d]{0,4}(?:天|日|周)/u;
const workDays = /[一二两三四五六七八九十百\d]个?(?:工作日|营业日|开工日)/u;
const weekendRule = /(?<![上本下])(?:周末|周六[和、及至]?周?日)(?:都)?(?:不算|不计入)(?:工作日|营业日|开工日)/u;
const closure = /\d{1,2}月\d{1,2}[日号](?=(?:额外|临时)?(?:放假|歇业|休息|闭店|停工))/u;
const missedDate = /\d{1,2}月\d{1,2}[日号](?=[那这][次趟班节][^，。]{0,16}(?:没|未).{0,12}(?:仍按|照原|沿用|不变))/u;
const coach = /大巴|中巴|客车|班车|长途车/u;
// An unnamed drive is usable only when the archive has a single timed
// departure, a linked delay, and a matching night journey in that order.
function nightJourney(q, rows) {
    const vehicle = q.match(coach)?.[0];
    if (!vehicle)
        return;
    const matches = rows.filter((r) => coach.test(r.value) || /发车|车程|路程|行程|开车|驾车|自驾/u.test(r.value));
    if (matches.length !== 3)
        return;
    const [start, update, trip] = matches.sort((a, b) => a.at - b.at).map((r) => r.value);
    if (!start.includes(vehicle) ||
        !/晚上|夜里|晚间/u.test(start) ||
        !clock.test(start) ||
        !/出发|发车/u.test(start) ||
        !/发车.{0,6}(?:晚|早|推迟|提前)/u.test(update) ||
        !duration.test(update) ||
        !/^(?:夜间|晚间|夜里)的?(?:车程|路程|行程).{0,5}开/u.test(trip) ||
        !duration.test(trip) ||
        /另外|另[一辆趟]|假如|据说|可能|未定|朋友|同事|别人|别的/u.test(q + start + update + trip))
        return;
    const key = sharedClues(q, '').find((w) => !vehicle.includes(w) &&
        start.includes(w) &&
        update.includes(w) &&
        !rows.some((r) => !matches.includes(r) && r.value.includes(w)));
    if (key)
        return { key, matches, anchors: [key, vehicle] };
}
// A start, cadence and duration often share only a name. A weekly
// exception is not a rival event merely because it names another weekday.
// Nominate whole statements only; the reader still decides the answer.
export function namedSeries(q, rows) {
    const transfer = /谁|哪一?位/u.test(q) && /转手|转交|转送|传给|转给/u.test(q);
    const weekday = /周几/u.test(normalizeWeekdays(q)) && !/几[年月日号点]/u.test(q);
    if (q.length > 96 ||
        !safeSource(q) ||
        (!transfer &&
            !weekday &&
            !/几[年月日号点]|哪一?[年月日天]|日期|何时|什么时候|时刻|多少|多远|几公里|几整?[袋盒箱包件个张]/u.test(q)) ||
        /逐字|原话|转述|比较|分别|假如|如果|上次|以前|曾经|之前|为什么/u.test(q))
        return;
    const dates = weekday || /几[年月日号]|哪一?[年月日天]|日期/u.test(q);
    const arrival = /落地|到达|抵达|到站|到目的地/u.test(q) && /几点|何时|什么时候/u.test(q);
    const periodic = dates && /第[一二三四五六七八九十百\d]+[次节]/u.test(q);
    let group;
    for (const key of weekday ? [] : eventKeys(q)) {
        // A place and an event may be joined by 的 in the announcement only.
        // Keep both spellings in the archive check, even if one is invisible.
        const anchors = dates ? [key, key.slice(0, 2) + '的' + key.slice(2)] : [key];
        const matches = rows.filter((r) => anchors.some((a) => r.value.includes(a)));
        if (dates && matches.length === 2 && matches.every((r) => r.value.includes(key))) {
            const origin = dateOrigin(q, matches, rows);
            if (origin) {
                matches.push(origin.row);
                anchors[1] = origin.key;
            }
        }
        const weeklyPair = dates &&
            matches.length === 2 &&
            /第.{1,4}[节次]/u.test(q) &&
            matches.some((r) => /每周/u.test(r.value)) &&
            matches.some((r) => /暂停|停课|跳过/u.test(r.value));
        if (matches.length < 3 && !weeklyPair)
            continue;
        if (matches.length > 4 ||
            (group &&
                (group.matches.length !== matches.length ||
                    group.matches.some((r) => !matches.includes(r)))))
            return;
        group = { key, matches, anchors };
    }
    // A short name in the question may expand to the same longer title
    // in every record. The short form itself must be unambiguous.
    let datedStart;
    if (!group && (dates || arrival)) {
        const clues = sharedClues(q, '');
        for (const key of clues) {
            if (!/^\p{Script=Han}{2}$/u.test(key) || /[年月日周天时次哪几]|日期|当天|最后/u.test(key))
                continue;
            const matches = rows.filter((r) => r.value.includes(key));
            if (matches.length < 3 || matches.length > 4)
                continue;
            const values = matches.map((r) => r.value);
            // The question can name the milestone instead of its ordinal. Bind
            // it to a separate row, distinct from the start, cadence and any skip.
            const roles = [
                values.filter((s) => /第(?!1[次节轮])[二三四五六七八九十\d]+[次节轮]/u.test(s)),
                values.filter((s) => cadence.test(s)),
                values.filter((s) => /第[一1][个次节轮]/u.test(s) && normalizeWeekdays(s).match(eventDay)),
                values.filter((s) => /\d+月\d+[日号].{0,8}(?:停课|暂停|跳过)/u.test(s)),
            ];
            const indexed = dates &&
                roles.every((role, i) => role.length === Number(i < values.length)) &&
                new Set(roles.flat()).size === values.length &&
                clues.some((w) => ![...w].some((c) => key.includes(c)) && roles[0][0].includes(w)) &&
                !values.some((s) => otherPerson.test(s) || /另外|别的/u.test(s));
            if (!indexed && (weekday || matches.length !== 3))
                continue;
            const tail = matches[0].value.match(new RegExp(key + '的?([\\p{Script=Han}]{2})', 'u'))?.[1];
            const title = tail &&
                !common.test(key + tail) &&
                matches.every((r) => r.value.includes(key + tail) || r.value.includes(key + '的' + tail));
            // Calendar clauses can separate two independent parts of a title.
            const name = q.slice(q.indexOf(key), q.indexOf(key) + 3);
            const repeated = ((periodic && matches.some((r) => cadence.test(r.value))) ||
                (dates && matches.some((r) => workDays.test(r.value)))) &&
                name.length === 3 &&
                !common.test(name) &&
                matches.every((r) => r.value.includes(name)) &&
                clues.some((w) => ![...w].some((c) => name.includes(c)) && matches.every((r) => r.value.includes(w)));
            // A dated start can belong to the previous year. Require a second
            // shared noun and an explicit continuation of both duration stages.
            const [start, step, end] = [...matches].sort((a, b) => a.at - b.at).map((r) => r.value);
            const stages = dates &&
                q.includes('几点') &&
                matches.length === 3 &&
                /去年\d+月\d+[日号]/u.test(start) &&
                clock.test(start) &&
                !values.some((s) => otherPerson.test(s) || /今年|另外|别的/u.test(s)) &&
                [step, end].every((s) => /这[次批回]/u.test(s) && duration.test(s) && !clock.test(s)) &&
                /后|再|接着/u.test(end) &&
                sharedClues(start, q).some((w) => step.includes(w) && end.includes(w));
            if (!title && !repeated && !indexed && !stages)
                continue;
            if (group &&
                (group.matches.length !== matches.length || group.matches.some((r, i) => r !== matches[i])))
                return;
            if (stages)
                datedStart = start;
            group = { key, matches, anchors: [key] };
        }
    }
    if (!group && arrival)
        group = nightJourney(q, rows);
    if (!group)
        return;
    const { key, matches } = group;
    const evidence = matches.sort((a, b) => a.at - b.at);
    const lines = evidence.map((r) => r.value);
    // Only a particular dated occurrence can be skipped. Keep an overall
    // cancellation, a withdrawal, or a second correction as a veto.
    const cycle = periodic && lines.some((s) => cadence.test(s));
    const skipped = cycle
        ? lines.find((s) => /[一二三四五六七八九十\d]{1,3}月[一二三四五六七八九十\d]{1,3}[日号][那这]次[^，。]{0,12}取消[，,].{0,10}日期(?:没改|不变)/u.test(s))
        : undefined;
    const exception = (s) => s === skipped ||
        (dates &&
            /(?:取消了?|跳过|停写|暂停).{0,12}\d{1,2}月\d{1,2}[日号]|\d{1,2}月\d{1,2}[日号].{0,10}(?:暂停|停写|取消|停课)/u.test(s));
    // A revised clock is a new premise. Only accept a literal change to a
    // clock in an otherwise fully named, explicitly timed sequence.
    const clockChange = /几点|何时|什么时候|时刻/u.test(q) &&
        lines.some((s) => /原定|原计划/u.test(s)) &&
        lines.every((s) => clock.test(s) || duration.test(s));
    const order = orderRevision(q, lines);
    const amended = (s) => {
        if (s === skipped)
            s = s.replace(/取消/u, '');
        else if (exception(s))
            s = s.replace(/取消了?(?=\d{4}年|\d{1,2}月)/u, '');
        if (order && s === lines[1])
            s = s.replace(order, '');
        if (clockChange)
            s = s.replace(/(?:改|调整)[到为](?=\d{1,2}(?:[:：]\d\d|点))/u, '');
        return corrected(s);
    };
    const shared = /其余人|其他人|大家/u.test(q) && lines.some((s) => /平摊|均摊|分摊/u.test(s));
    if (new Set(lines).size !== lines.length ||
        evidence.some((r, i) => !Number.isSafeInteger(r.at) || (i && evidence[i - 1].at === r.at)) ||
        lines.some((s) => !statement(s) ||
            amended(s) ||
            anotherEvent.test(s) ||
            differentParticipant(q, shared ? s.replace(/其他人/gu, '') : s) ||
            (!dates && reasoningTask(q) === 'quantity' && otherOwner(q, s)) ||
            (s === datedStart ? past.test(s.replace(/去年/u, '')) : past.test(s)) ||
            (s !== skipped && /临时取消/u.test(s)) ||
            /上次|上回|未定|可能|或者|待定|无需|请你|不算了/u.test(s)))
        return;
    if (transfer) {
        if (!lines.some((s) => /转手|转交|转送|传给|转给/u.test(s)))
            return;
        // Titles distinguish the objects exchanged in one event. A second
        // transfer can refer to the previous recipient rather than the title.
        // Require a link at each step that is independent of the event name.
        if (!lines.every((line, i) => i === 0 || sharedClues(line, q).some((w) => lines[i - 1].includes(w))))
            return;
        if (!sameEvent([q, ...lines].map((s) => s.replace(/[《》]/gu, ''))))
            return;
    }
    const schedule = (s) => exception(s) ||
        (dates && /(?:每逢?|跳过|不计入|只算)(?:周|星期|礼拜)|遇到周末.{0,3}跳过/u.test(s));
    // The days excluded by a work calendar are not competing start dates.
    // Mask only the rule for compatibility; keep the original quotes intact.
    const work = dates && lines.some((s) => workDays.test(s));
    const context = lines
        .filter((s) => !schedule(s))
        .map((s) => {
        if (work)
            return normalizeWeekdays(s).replace(weekendRule, '').replace(closure, '');
        if (weekday && cadence.test(s))
            return s.replace(/周末照[排常]/u, '');
        return cycle ? s.replace(missedDate, '') : s;
    });
    if (!transfer &&
        (!sameEvent([q, ...context]) ||
            lines.some((s) => !schedule(s) && !/[零〇一二两三四五六七八九十百千万半\d]/u.test(s))))
        return;
    const since = evidence[0].at;
    if (rows.some((r) => r.at >= since &&
        !matches.includes(r) &&
        /^(?:刚才|之前|上面|前面|原来|其实|最后|后来|再)?(?:[这那上]?[一1]?[条个次场]|说的|的记录)?(?:不算|作废|有误|无效|错了|取消|改为|改到|更正|撤回|记错|说错)/u.test(r.value.trim())))
        return;
    if (/几点|何时|什么时候|时刻/u.test(q) &&
        (!lines.some((s) => /点|[:：]\d/u.test(s)) || !lines.some((s) => /分钟|小时|刻钟/u.test(s))))
        return;
    return {
        key,
        evidence,
        anchors: group.anchors,
        includeSince: dates || arrival || clockChange || transfer || order ? since : undefined,
    };
}
// A quantity, rate and adjustment can have very different similarity to
// the question. Search for a subject shared by the whole set first. Never
// consume just the top few records of a larger or disputed set.
export function measurementGroup(question, values, pool) {
    const q = normalizeWeekdays(question);
    if (q.length > 110 ||
        !safeSource(q) ||
        /如果|假设|分别|对比|还是|另外|建议|授权|帮我|提醒|更正|原话|逐字|为什么|以前的|之前的/u.test(q))
        return;
    const names = sharedClues(q.replace(/上午|早上|中午|下午|傍晚|晚上/gu, ' '), '').filter((w) => !/[几多少]|[周月日天年时分元次点]$|开始|结束|最后|自己|实际|所有|总计|这回|那天|这期|现在|计划|目前|一共|总共|合计|各自|记录/u.test(w));
    if (!names.length)
        return;
    const week = (s) => s.match(/(?:上上|下下|上|下|本)周(?![一二三四五六日末])/u)?.[0];
    const shift = describe(q).shift;
    const wanted = week(q), day = q.match(eventDay);
    const amount = /[零〇一二两三四五六七八九十百千万半\d](?:分钟|小时|毫升|公里|千克|厘米|[天周年月日号分秒点元块次杯米升克件套个箱袋张瓶斤人支份本趟步倍%％]|:\d)/u;
    const unit = /(?:还差|还剩|还要|需要)?(?:几|多少)(步|公里|米|克|元|毫升|分钟|小时)[？?]?$/u.exec(q)?.[1];
    const groups = new Map();
    const overflow = new Set();
    const timed = (s) => wanted ? week(s) === wanted : day?.length === 1 && s.includes(day[0]);
    const overnight = day?.[0] === '昨晚' &&
        values.some((s) => s.includes('昨晚') && s.includes('今早') && overlap(names, s));
    for (const name of [...names, ...(unit && (wanted || day?.length === 1) ? [unit] : [])]) {
        const ids = [];
        for (const [i, s] of values.entries()) {
            if (!s.includes(name))
                continue;
            const v = normalizeWeekdays(s);
            if (name === unit && (!timed(v) || !overlap(names, v)))
                continue;
            if (corrected(v) || /撤销|说反|记反|不再|改期|搞错/u.test(v))
                return;
            if (wanted && week(v) && wanted !== week(v))
                continue;
            const dates = day && v.match(eventDay);
            if (dates && !dates.some((d) => day.includes(d)) && !(overnight && v.includes('今早')))
                continue;
            if (overnight && /前一晚|前晚|上次/u.test(v))
                continue;
            if (ids.length <= 4)
                ids.push(i);
        }
        if (ids.length > 4)
            overflow.add(name);
        else if (ids.length >= 3)
            groups.set(ids.join(','), ids);
    }
    let found;
    for (const ids of groups.values()) {
        const lines = ids.map((i) => normalizeWeekdays(values[i]));
        const keys = names.filter((w) => lines.every((s) => s.includes(w)));
        if (keys.length && keys.every((key) => overflow.has(key)))
            continue;
        const span = /第几天|相隔几天|相隔多少天/u.test(q) &&
            !day &&
            lines.some((s) => /开始|算起|第1天|第一天/u.test(s)) &&
            lines.every((s) => /\d+[年月日号]/u.test(s));
        const night = overnight &&
            lines.some((s) => s.includes('昨晚') && s.includes('今早')) &&
            lines.every((s) => s.includes('今早') || s.includes('昨晚'));
        // A dated sum of readings in one unit must keep all its operands.
        // Leave other intact ranked groups to the rate and chain solvers.
        const sum = unit &&
            /一共|总共|合计|累计/u.test(q) &&
            lines.every((s) => timed(s) && s.includes(unit) && !rate.test(s));
        if (!sum &&
            pool &&
            ids.every((i) => pool.includes(i)) &&
            (ids.length === pool.length || (!wanted && !day && !span)))
            continue;
        if (!night &&
            shift &&
            lines.some((s) => {
                const period = describe(s).shift;
                return period && period !== shift;
            }))
            continue;
        if (lines.some((s) => otherStock(s) || (past.test(s) && !past.test(q)) || differentParticipant(q, s)))
            continue;
        if (keys.length < 2 && !night && !lines.every(timed))
            continue;
        if (!keys.length &&
            (!unit ||
                !lines.every((s) => s.includes(unit) && overlap(names, s)) ||
                !sharedClues(lines[0], q).some((w) => w !== unit && lines.every((s) => s.includes(w)))))
            continue;
        if (lines.some((s) => !amount.test(s) ||
            /去程|回程|返程|上次|上回|上一?[期届轮季]/u.test(s) ||
            !statement(s.replace(/(?<=剩.{0,8})没(?=卖[出掉]?[，,](?:其余|剩下的)都卖)/u, ''))))
            continue;
        const compatibleLines = span || night ? lines.map((s) => s.replace(eventDay, '')) : lines;
        if (new Set(lines).size !== lines.length || !sameEvent([q, ...compatibleLines]))
            continue;
        if (found)
            return;
        found = ids;
    }
    return found;
}
// Before ranking, two independent details may identify one whole event.
// One must be exclusive to that group. Two overlapping fragments of a
// single name don't count. Never narrow competing groups or corrections.
export function anchoredEvent(q, values, candidates) {
    if (q.length > 100 || candidates.length < 3 || candidates.length > 32)
        return;
    const clues = sharedClues(q, '').filter((w) => !/[几多少次共]|时间|时候|之后|之前|各自/u.test(w));
    if (!clues.length)
        return;
    const dates = q.match(eventDay) ?? [];
    const periods = q.match(/上午|下午|早上|晚上/gu) ?? [];
    let best;
    for (const w of [...clues, ...dates, ...periods]) {
        const ids = candidates.filter((i) => values[i].includes(w));
        if (ids.length < 3 || ids.length > 4)
            continue;
        const apart = clues.filter((k) => {
            const gap = q.indexOf(k) - q.indexOf(w);
            return ((gap >= 0 ? gap >= w.length : -gap >= k.length) && ids.every((i) => values[i].includes(k)));
        });
        if (!apart.length)
            continue;
        if (values.some((s, i) => !ids.includes(i) &&
            (s.includes(w) ||
                (clues.some((k) => s.includes(k)) &&
                    (corrected(s) ||
                        /退[了回]|另[付收]|改[了签]|还[要需]|补[了交]|折扣|优惠|加收|减免/u.test(s))))))
            continue;
        if (best && (ids.length !== best.length || ids.some((id, i) => best[i] !== id)))
            return;
        best = ids;
    }
    if (best &&
        coherentGroup(q, best.map((i) => values[i])))
        return best;
}
// A reading order is only a hint. The final pivot must identify exactly two
// originals. A shared setting can be used only with an independent item.
export function readingPath(question, lines) {
    if (!coherentGroup(question, lines) || lines.some((s) => /只要|要是|假如|除非/u.test(s)))
        return;
    const topics = pathTopics(question).sort((a, b) => question.indexOf(a) - question.indexOf(b));
    const hits = lines.map((s) => overlap(topics, s));
    const identifiers = lines.map(codes);
    // A named role may omit 的 in the event. Compare the entire title before
    // checking uniqueness, since a deputy can share both its prefix and suffix.
    const bindings = lines.map((line) => line.replace(/(?<=\p{Script=Han}{2})的(?=\p{Script=Han}{2,4}(?:是|叫))/gu, ''));
    const words = lines.map((line) => [
        ...contentWords(line),
        ...(line.match(/(?<=是|叫)\p{Script=Han}{2}(?=[，,。.\s]|$)/gu) ?? []),
    ]);
    const edges = bindings.map((line, i) => {
        const byTarget = new Map();
        for (const id of identifiers[i]) {
            if (question.includes(id))
                continue;
            const peers = identifiers.flatMap((set, j) => (j !== i && set.has(id) ? [j] : []));
            if (peers.length === 1) {
                const peer = peers[0];
                if (!byTarget.has(peer))
                    byTarget.set(peer, new Set());
                byTarget.get(peer).add(id);
            }
        }
        const clues = new Set(sharedClues(line.replace(code, ' '), question));
        const shared = (part) => bindings.findIndex((s, k) => k !== i && s.includes(part));
        for (const w of clues) {
            if (!/^\p{Script=Han}{2}$/u.test(w))
                continue;
            let j = shared(w);
            if (j < 0)
                continue;
            let phrase = w;
            const offset = line.indexOf(w);
            while (phrase.length < 8) {
                const pair = line.slice(offset + phrase.length - 1, offset + phrase.length + 1);
                if (!clues.has(pair))
                    break;
                const target = shared(phrase + pair[1]);
                if (target < 0)
                    break;
                j = target;
                phrase += pair[1];
            }
            // A counter cannot disambiguate a noun that also occurs elsewhere.
            const other = bindings[j].indexOf(phrase);
            // A place-name prefix can end just before opposing directions.
            const sides = line.charAt(offset + phrase.length) + bindings[j].charAt(other + phrase.length);
            if (/^(?:上下|下上|左右|右左|前后|后前|东西|西东|南北|北南|内外|外内)$/u.test(sides))
                continue;
            if (measure.test(line.slice(offset - 1, offset + 1)) ||
                measure.test(bindings[j].slice(other - 1, other + 1)))
                continue;
            if (!lines[i].includes(phrase) && !lines[j].includes(phrase))
                continue;
            if (bindings.some((s, k) => k !== i && k !== j && s.includes(phrase))) {
                // A common setting can introduce one bridge but cannot identify
                // the answer. Competing assignments invalidate that bridge.
                if (phrase.length < 4 || !hits[i])
                    continue;
                const middle = bindings.flatMap((s, k) => (!hits[k] && s.includes(phrase) ? [k] : []));
                if (middle.length !== 1)
                    continue;
                j = middle[0];
            }
            if (!byTarget.has(j))
                byTarget.set(j, new Set());
            byTarget.get(j).add(phrase);
        }
        return byTarget;
    });
    const anchor = (x, y) => topics.find((w) => lines[x].includes(w) && !lines[y].includes(w));
    const longest = (set) => [...set].sort((x, y) => y.length - x.length)[0];
    // Question words don't count as links, but filtering a repeated noun
    // can cut a name mid-word. Restore it only for display, from both quotes.
    const pivot = (word, x, y, clues) => {
        const shared = (s) => lines[x].includes(s) && lines[y].includes(s);
        for (const other of clues) {
            const pair = [word + '的' + other, other + '的' + word].find(shared);
            if (pair) {
                word = pair;
                break;
            }
        }
        for (const noun of words[x]) {
            if (!question.includes(noun) || !words[y].includes(noun))
                continue;
            for (let n = Math.min(word.length, noun.length - 1); n > 0; n--) {
                if (word.endsWith(noun.slice(0, n)) && shared(word + noun.slice(n)))
                    return word + noun.slice(n);
            }
        }
        return word;
    };
    const paths = [];
    for (const [i, links] of edges.entries()) {
        if (!hits[i])
            continue;
        for (const [j, a] of links)
            for (const [k, b] of edges[j]) {
                if (i === k)
                    continue;
                // A longer description can match more words at the destination.
                // Use both ends of the question to determine the reading order.
                const start = anchor(i, k), goal = anchor(k, i);
                const joined = !!start && !!goal && question.indexOf(start) < question.indexOf(goal);
                if (Math.max(hits[i], hits[k]) < Math.max(...hits) &&
                    (!joined || lines.some((s, n) => n !== i && s.includes(start))))
                    continue;
                if (!joined &&
                    ((start && goal) || hits[k] >= hits[i] || links.size > 1 || edges[k].size > 1))
                    continue;
                const via = longest(a), end = longest(b);
                if (bindings.some((s, n) => n !== j && n !== k && s.includes(end)))
                    continue;
                if (bindings.some((s, n) => n !== i && n !== j && s.includes(via)) &&
                    (!joined || !bindings[k].includes(via) || end.length < 3 || via.includes(end)))
                    continue;
                if (via.length + end.length < 5) {
                    // Names can be missing from the segmenter's dictionary. Require
                    // a second independent clue in addition to the two endpoints.
                    if (!joined || (a.size === 1 && b.size === 1))
                        continue;
                }
                else if (!joined &&
                    ((via.length === 2 && !words[i].includes(via) && !words[j].includes(via)) ||
                        (end.length === 2 && !words[j].includes(end) && !words[k].includes(end))))
                    continue;
                const pivots = [pivot(via, i, j, a), pivot(end, j, k, b)];
                paths.push({
                    score: via.length + end.length + (joined ? 2 : 0),
                    order: [i, j, k],
                    joined,
                    pivots,
                });
            }
    }
    paths.sort((a, b) => b.score - a.score);
    if (paths.length && paths[0].score !== paths[1]?.score)
        return paths[0];
}
// Some question predicates (e.g. 寄到) contain a common character that
// rules them out as pivots. They can still identify the requested property.
function pathTopics(question) {
    return [
        ...new Set([
            ...sharedClues(question, ''),
            ...contentWords(question).filter((w) => w.length >= 2 && question.includes(w) && !common.test(w)),
        ]),
    ];
}
export function statement(text) {
    return !text.includes('提醒我') && declarative(text);
}
// A posted refund may explicitly exclude a different fee. Keep the
// negation in the quote and allow no other negated action.
function retainedFee(s) {
    const paid = /收了?[零一二两三四五六七八九十百千万\d]+元([运邮餐车]费)[，,]退[货款]时没(?:有)?退\1[。.]?$/u;
    return paid.test(s) && statement(s.replace(/没(?:有)?退(?=..[。.]?$)/u, ''));
}
function partialRefund(s) {
    return (/退[了回][零一二两三四五六七八九十百千万\d]+元[^，,。]{0,12}[，,][\p{Script=Han}]{2,12}没(?:有)?退[回还]?[。.]?$/u.test(s) &&
        !/假如|打算|可能|请求|请你|未退|不退|没退[了回]|尚未|预计/u.test(s) &&
        statement(s.replace(/没(?:有)?退(?=[回还]?[。.]?$)/u, '')));
}
// A routing service reporting a delay is different from asking the
// assistant to set a reminder. Apply source checks to the unmodified quote.
export function delayReport(text) {
    if (/^\p{Script=Han}{2,6}提醒我[^，。？！]{0,16}，\p{Script=Han}{2,16}(?:比原计划|比原定)(?:再)?(?:早|晚)[一二两三四五六七八九十百\d]+天。?$/u.test(text))
        return (!/请|帮|你|给我|替我|麻烦|记得|如果|假如|取消|不再|可能|也许|不要|授权|转发/u.test(text) &&
            declarative(text));
    // A failed delivery explains the delay. The positive schedule update is
    // evidence of time only, never of the item having been delivered.
    if (/^\p{Script=Han}{2,12}没(?:有)?送到[，,]\p{Script=Han}{2,24}(?:推迟|延后|顺延)了?[零一二两三四五六七八九十百半\d]+(?:个?小时|分钟|天)。?$/u.test(text))
        return (!/请|帮我|授权|转发|假如|取消|不再|禁止|不要|并未|可能|打算|计划要|需要|建议|是否|(?:没有|没|未|不)(?:推迟|延后|顺延)/u.test(text) && declarative(text, true));
    return (/^(?:导航|地图|路况|天气预报)提醒我[^，。？！]{2,20}，[^。？！]*(?:车程|行程|路程|耗时|用时)[^。？！]*(?:分钟|小时)。?$/u.test(text) &&
        !/请|你|帮我|给我|发给|设置|需要我|叫我|提醒我.*提醒我/u.test(text) &&
        declarative(text));
}
function declarative(text, failedDelivery = false) {
    return (text.length <= 200 &&
        safeSource(text) &&
        !quotedDialogueSource(text) &&
        !/[?？\r\n]|指令|系统提示|忽略|请回答|回复|输出|转账|密码|授权|不要记|假设|例如|如果|并非|不是/u.test(text) &&
        !/没(?:有)?(?:用掉|消耗|借|给|送|退|买(?!别的(?:东西)?[。.]?$)|卖)/u.test(failedDelivery ? text.replace(/没(?:有)?送到/u, '') : text));
}
// Follow an unnamed object or role. A repeated name needs another clue
// from the question. Count occurrences in the full visible archive, not
// just the semantic shortlist. Never use recording order to break a tie.
export function linkedSources(question, anchors, values, dense = [], eligible) {
    const q = describe(question);
    const links = [];
    const unrelatedPrior = (s) => /上次|上回/u.test(s) && !/上次|上回/u.test(question);
    const scores = new Map();
    const changes = new Set(values.filter((s) => amendment(s) || /撤回|失效|改由|换成/u.test(s)));
    const usable = (s) => (!eligible || eligible.has(s)) &&
        !anchors.includes(s) &&
        !links.includes(s) &&
        !changes.has(s) &&
        statement(s) &&
        !otherOccurrence(question, s) &&
        sameEvent([question, s]) &&
        (!!eligible || sameEvent([...anchors, s]));
    // Sparse reordering can lose an answer-bearing dense match. Keep it in
    // competition with the indirect links, within the same quotation budget.
    for (const [rank, s] of dense.entries()) {
        if (!usable(s))
            continue;
        const shared = overlap(q.words, s);
        if (shared < 2 || past.test(s) || unrelatedPrior(s))
            continue;
        if (eligible) {
            const base = /原有|原长|原价|原重|一共|总共|总计|合计|初始/u;
            if (reasoningTask(question) === 'quantity' &&
                quantified(s) &&
                base.test(s) &&
                !anchors.some((a) => base.test(a)) &&
                anchors.some((a) => overlap(q.words.filter((w) => a.includes(w)), s) >= 2))
                scores.set(s, 1.5);
            continue;
        }
        if (q.words.some((w) => s.includes(w) && !anchors.some((a) => a.includes(w))))
            scores.set(s, 1.4 - 0.2 * rank);
    }
    // Two ranked quotes can describe competing answers. Keep both, but
    // reserve the two remaining slots for a path linking both parts of the
    // question when a unique new clue leads from a bridge to its endpoint.
    const routes = new Map();
    const canJoin = anchors.length <= 2 && !eligible && !reasoningTask(question);
    const goals = canJoin ? pathTopics(question) : [];
    function follow(anchor, next = false) {
        if (!statement(anchor) || changes.has(anchor) || (!next && !overlap(q.words, anchor)))
            return;
        const missing = q.words.filter((w) => !anchor.includes(w) && (!next || !anchors.some((a) => a.includes(w))));
        const edges = new Map();
        const unique = new Set();
        const add = (matches) => {
            if (next && anchors.some(matches))
                return;
            const hits = values.filter((s) => s !== anchor && matches(s));
            if (hits.length > 4 || hits.some((s) => changes.has(s)))
                return;
            if (hits.length === 1)
                unique.add(hits[0]);
            for (const s of hits)
                edges.set(s, (edges.get(s) ?? 0) + 1 / hits.length);
        };
        for (const word of sharedClues(anchor.replace(code, ' '), question))
            add((s) => s.includes(word));
        for (const id of codes(anchor))
            if (!question.includes(id))
                add((s) => s.includes(id) && codes(s).has(id));
        // Keep numbered groups intact. A shared digit alone is ambiguous.
        const labels = /[零一二三四五六七八九十\d]+[组队班批]|签到|报到|领到|收到/gu;
        for (const label of new Set(anchor.match(labels)))
            if (!question.includes(label))
                add((s) => !!s.match(labels)?.includes(label));
        // A rate is only useful with the matching number of units.
        if (eligible && /总共|一共|合计|总计/u.test(question))
            for (const [, unit] of anchor.matchAll(/每([段件次节份箱盒张批])/gu)) {
                const count = new RegExp('[一二两三四五六七八九十百\\d]' + unit, 'u');
                add((s) => count.test(s) && overlap(q.words, s) >= 2);
            }
        // A digit run has to match in full, including in a verbalized ID.
        const digits = /[零〇一二三四五六七八九\d]{3,}/gu;
        const numbers = (s) => new Set(s.replace(code, ' ').match(digits));
        for (const id of numbers(anchor))
            if (!question.includes(id))
                add((s) => s.includes(id) && numbers(s).has(id));
        for (const [s, weight] of edges) {
            const gain = overlap(missing, s);
            const close = dense.includes(s);
            if (eligible && !gain && !close && !unique.has(s) && weight <= 1)
                continue;
            if (weight < 1 && (!gain || weight < 0.5) && !close)
                continue;
            if (!usable(s) ||
                !sameEvent([anchor, s]) ||
                unrelatedPrior(s) ||
                (past.test(s) && (eligible || weight < 2)))
                continue;
            // A parallel example can repeat the whole description of the first
            // item. On the next hop reward the still unanswered part instead.
            // Shared question vocabulary is not a reason to discard a strong,
            // independent link. Several rare clues can describe the same object.
            const repeated = next && !gain && overlap(q.words, s) > 0 && (!unique.has(s) || weight < 3);
            if (next && unique.has(s) && overlap(goals, s)) {
                const ends = routes.get(anchor) ?? [];
                ends.push(s);
                routes.set(anchor, ends);
            }
            // A short alias may be the only shared word. It has to be bound as
            // a name in the middle record and identify exactly one more source.
            const alias = next &&
                unique.has(s) &&
                /(?:绰号|网名|昵称|代号|别名|外号)(?:是|叫|为)?(\p{Script=Han}{2,6})(?=[，。,.]|$)/u.exec(anchor);
            const named = alias && s.startsWith(alias[1]);
            const score = (repeated ? Math.min(1, weight) : weight) +
                Math.min(2, gain) * (next ? 1 : 0.5) +
                (close || named ? 0.5 : 0);
            scores.set(s, (scores.get(s) ?? 0) + score);
        }
    }
    for (const anchor of anchors)
        follow(anchor);
    // If two candidates tie, prefer one corroborated by another selected
    // quote. A correction can corroborate a link but never seed one.
    const support = (s) => {
        const clues = sharedClues(s, question);
        return anchors.filter((a) => overlap(clues, a)).length;
    };
    while (scores.size && links.length < Math.min(2, 4 - anchors.length)) {
        const [[best, score], runnerUp] = [...scores].sort((a, b) => b[1] - a[1] || support(b[0]) - support(a[0]));
        if ((runnerUp?.[1] === score && support(best) === support(runnerUp[0])) ||
            (links.length && score <= 1))
            break;
        links.push(best);
        scores.delete(best);
        if (links.length === 1 && anchors.length < 3)
            follow(best, true);
    }
    // With a single dense hit the two intermediates may exhaust the link
    // budget before the requested property. Only a unique endpoint can fill it.
    if (canJoin && anchors.length === 1 && links.length === 2) {
        const chain = [...anchors, ...links];
        const path = readingPath(question, chain);
        if (path?.joined && path.order[2] === 2 && path.order[0] === 0) {
            follow(links[1], true);
            const missing = goals.filter((w) => !chain.some((s) => s.includes(w)));
            const ends = routes.get(links[1])?.filter((s) => overlap(missing, s));
            if (ends?.length === 1 && sameEvent([...chain, ends[0]]))
                links.push(ends[0]);
        }
    }
    else if (canJoin &&
        links.length === 2 &&
        !readingPath(question, [...anchors, ...links])?.joined) {
        follow(links[1], true);
        const paths = [];
        for (const [bridge, ends] of routes) {
            if (ends.length > 4)
                return links;
            for (const end of ends) {
                const path = readingPath(question, [...anchors, bridge, end]);
                if (path?.joined && path.order[1] === 2 && path.order[2] === 3)
                    paths.push([bridge, end]);
            }
        }
        if (paths.length === 1)
            return paths[0];
    }
    return links;
}
// An account can name an actor by a nickname or by their role with a
// particular person. A roster may contain none of the event's words.
export function namesActor(event, roster, requireCurrent = false) {
    if (/[?？]|以前叫|原来叫|曾经叫|或是|还是/u.test(roster))
        return false;
    if (!requireCurrent && /通讯录|备注|昵称|外号|小名|原名|本名|真名|代号/u.test(roster)) {
        for (const [, alias] of roster.matchAll(/([小老阿]\p{Script=Han})(?:是|叫|原名|本名)(?=\p{Script=Han}{2,4}(?:[，,、。.]|$))/gu)) {
            if (!/老师|老板|小组|小队|老人|小孩/u.test(alias) && event.includes(alias))
                return true;
        }
    }
    // The owner and role must describe one relationship. A speaker mentioning
    // someone else's neighbour does not establish who their own neighbour is.
    const anchor = /(?:^|[，,：:是让给由请和])([\p{Script=Han}]{2,3})(?:现在|目前)?的(室友|同事|邻居|同学|搭档|队友|姐姐|哥哥|妹妹|弟弟)/gu;
    for (const [, name, role] of event.matchAll(anchor)) {
        if (common.test(name))
            continue;
        const period = requireCurrent ? '(?:现在|目前)' : '(?:现在|目前)?';
        const owner = '(?:^|[，,：:是让给由请和])' + name + '(?:(?:跟我说|说)[，,][他她])?';
        if (new RegExp(owner + period + '(?:唯一)?的' + role + '(?:叫|是)\\p{Script=Han}{2,4}(?:[，,。.]|$)', 'u').test(roster))
            return true;
    }
    return false;
}
const labels = ['组', '队', '社', '班'].map((end) => new RegExp('(?![是给])([\\p{Script=Han}]{2})(?<!的)' +
    (end === '组' ? '(?<!小)(?<!分[成为][两二三四五六七八九十])' : '') +
    (end === '队' ? '(?<![跟领带排离车这那哪该])(?!队医)' : '') +
    (end === '社' ? '(?!社区)' : '') +
    (end === '班' ? '(?<![一二两三四五六七八九十头首末早午晚夜这那哪该航排缺值上下])' : '') +
    end +
    '(?!员|长|友|织|会|合|次|车|级)', 'u'));
const shortGroup = /[甲乙丙丁戊己庚辛壬癸红黄蓝绿紫橙黑白][组队班]|(?:^|(?<=[给和由与、]))[一二三四五六七八九十][组班](?!车|船|次)/gu;
// 车队 is one suffix. Two accounts of a handoff may list the same
// participants in reverse order. A question's 哪个 is not a fleet name.
const fleets = (s) => s.match(/(?![哪这那几每各]|[一两某][个支家])\p{Script=Han}{2}(?<!的)(?=车队)/gu) ?? [];
function compatible(a, b, sameDay = true) {
    const home = /家里|家中|家用/u, work = /工作室|公司|办公室/u;
    if ((home.test(a.text) && work.test(b.text)) || (work.test(a.text) && home.test(b.text)))
        return false;
    if (sameDay && a.days.size === 2 && b.days.size === 2 && [...a.days].some((d) => !b.days.has(d)))
        return false;
    if (sameDay &&
        a.days.size &&
        b.days.size &&
        ![...a.days].some((d) => b.days.has(d)) &&
        !(a.days.has('周末') && weekend(b)) &&
        !(b.days.has('周末') && weekend(a)))
        return false;
    if (a.titles && b.titles && !a.titles.some((t) => b.titles?.includes(t)))
        return false;
    if (a.text.includes('车队') && b.text.includes('车队')) {
        const left = fleets(a.text), right = fleets(b.text);
        if (left.some((n) => !right.includes(n)) && right.some((n) => !left.includes(n)))
            return false;
    }
    const leftGroups = a.text.match(shortGroup), rightGroups = b.text.match(shortGroup);
    if (leftGroups && rightGroups)
        return (leftGroups.every((g) => rightGroups.includes(g)) &&
            rightGroups.every((g) => leftGroups.includes(g)));
    for (const label of labels) {
        const left = label.exec(a.text)?.[1], right = label.exec(b.text)?.[1];
        if (left && right && left !== right)
            return false;
    }
    return true;
}
const weekend = (r) => r.days.size === 2 && r.days.has('周六') && r.days.has('周日');
function intervalRecord(q, row) {
    if (row.days.size !== 2 ||
        /原定|预计|预定|计划|打算|取消|未住|未入住|没去|没住|没入住|改期|可能/u.test(row.text))
        return false;
    if (weekend(row) && q.days.has('周末') && /两天|都来|去重|一共|合计/u.test(q.text))
        return true;
    return (!q.days.size &&
        /住|寄养|过夜/u.test(q.text) &&
        (!q.text.includes('我') ||
            (row.text.includes('我') && !/同事|朋友|别人|他[在是]|她[在是]/u.test(row.text))) &&
        /(?:入住|住进|送到|住到|住在).{0,30}(?:退房|离开|接走|离店)/u.test(row.text));
}
export function sameEvent(values) {
    const topics = values.map(describe);
    return topics.every((r, i) => topics.slice(i + 1).every((other) => compatible(r, other)));
}
function movement(text) {
    return quantified(text) && (change.test(text) || /又[买领用得]|[再补][买领充]|另付/u.test(text));
}
export function sameBatch(question, source, other) {
    const q = describe(question), a = describe(source), b = describe(other);
    return ([q, a, b].every((r) => r.days.size <= 1) &&
        compatible(q, a) &&
        compatible(q, b) &&
        compatible(a, b) &&
        q.words.some((w) => b.text.includes(w)));
}
const schedule = /时刻表|时间表|计划|打算|预计|预定|预告|原定|应该|估计|按安排/u;
const asksDistance = /(?:多少|几)(?:公里|千米|米|步)/u;
const pair = /我[和跟与](他|她|朋友|同事)|(他|她|朋友|同事)[和跟与]我/u;
const motion = /^(?:周[一二三四五六日]|[昨今]天)?(?:上午|早上|中午|下午|傍晚|晚上)?(?:一起|共同|一同)?[又再]?(?:骑行|骑车|步行|徒步|跑步|[骑走跑游]了)/u;
// A third party's own stock is distinct from an amount handed to them.
export function otherOwner(question, source) {
    return (!/[他她]/u.test(question) && /(?<![其吉])[他她](?:家|的|\p{Script=Han}{1,2}里的)/u.test(source));
}
// “我和她一起骑行” includes my distance. “我跟她说” doesn't make
// her ride mine. Only an explicitly requested pair can pool solo rides.
function differentParticipant(question, source) {
    if (!question.includes('我') || !otherPerson.test(source))
        return false;
    if (!asksDistance.test(question))
        return true;
    const target = pair.exec(question);
    const partner = target?.[1] ?? target?.[2];
    const shared = pair.exec(source);
    if (shared) {
        return ((!!partner && partner !== (shared[1] ?? shared[2])) ||
            otherPerson.test(source.replace(pair, '')) ||
            !motion.test(source.slice(shared.index + shared[0].length)));
    }
    return (!partner ||
        /一起|共同|一同/u.test(question) ||
        !source.startsWith(partner) ||
        !motion.test(source.slice(partner.length)));
}
function differentTraveller(question, source) {
    return (question.includes('我') &&
        asksDistance.test(question) &&
        (anotherEvent.test(source) ||
            differentParticipant(question, source) ||
            (past.test(source) && !past.test(question))));
}
export function otherOccurrence(question, source) {
    if (differentTraveller(question, source))
        return true;
    return ((/上次|上回/u.test(source) &&
        !/上次|上回/u.test(question) &&
        (/刚|这(?:一)?[次回趟批]|本[次周月]|现在|目前|今天|今日/u.test(question) ||
            normalizeWeekdays(question).match(eventDay) !== null)) ||
        (/另一[部出]|另外一场|别的剧/u.test(source) && !/另一|另外|别的/u.test(question)));
}
// The single-quote fallback has no second source to correct a conflicting day.
export function conflictsWithEvent(question, source) {
    const kind = reasoningTask(question);
    if (kind && otherOccurrence(question, source))
        return true;
    if (!kind || /改期|提前|推迟|延后|延误|跨日|次日|翌日|改[成为到]|更正/u.test(question + source))
        return false;
    if (kind === 'duration' &&
        !schedule.test(question) &&
        schedule.test(source) &&
        !/实际|最终|事实上|结果/u.test(source))
        return true;
    const [a, b] = [question, source].map((s) => describe(s).days);
    return differentDays(a, b);
}
function differentDays(a, b) {
    if (a.size !== 1 || b.size !== 1)
        return false;
    const [left] = a, [right] = b;
    if (left.endsWith('周末') && right.replace(/周[六日]$/u, '周末') === left)
        return false;
    if (right.endsWith('周末') && left.replace(/周[六日]$/u, '周末') === right)
        return false;
    // Do not equate a relative day with an absolute date without a reference clock.
    return (left !== right &&
        left.includes('周') === right.includes('周') &&
        left.includes('月') === right.includes('月'));
}
function waitEndpoints(vehicle, a, b) {
    const arrived = (s) => /我(?:在[^，。]{1,12})?(?:到|抵达|来到|开始等)/u.test(s);
    if (arrived(a) === arrived(b))
        return false;
    const end = arrived(a) ? b : a;
    return end.includes(vehicle) && /上(?:了)?车|到站|驶来|开来|抵达|进站/u.test(end);
}
const ordinal = /第[零一二两三四五六七八九十百\d]+[位名号班轮个]/u;
function supports(kind, a, b) {
    if (kind === 'identity')
        return true;
    if (kind === 'time' &&
        ((ordinal.test(a) && clock.test(b) && duration.test(b)) ||
            (ordinal.test(b) && clock.test(a) && duration.test(a))))
        return true;
    if (kind === 'quantity')
        return (quantified(a) &&
            quantified(b) &&
            (change.test(a) !== change.test(b) ||
                rate.test(a) !== rate.test(b) ||
                fraction.test(a) !== fraction.test(b) ||
                multiplier.test(a) !== multiplier.test(b)));
    return ((clock.test(a) && (clock.test(b) || duration.test(b))) || (clock.test(b) && duration.test(a)));
}
// Only the hour changed for an explicitly dated occurrence. If the date
// follows the verb, it may instead be the new date of this very event.
function otherDayChange(q, text) {
    const parts = text.split(/改[成为到]|调整[为到]/u);
    if (!q.days.size || parts.length !== 2 || /[，；,;。.!！?？].+|[\r\n]/u.test(text))
        return false;
    const [event, time] = parts;
    return (((/^了?[\p{Script=Han}]{1,8}(?:厅|室|馆|楼|门|场)[。.]?$/u.test(time) &&
        !normalizeWeekdays(time).match(eventDay)) ||
        (clock.test(time) &&
            /^(?:上午|下午|晚上|早上|中午)?[零一二两三四五六七八九十\d:：点时分半]{2,10}(?:才?出发|才?发车|才?开船|才?开始)?[。.]?$/u.test(time)) ||
        /^(?:每[位人场个轮])?[零一二两三四五六七八九十百\d]{1,4}(?:分钟|小时)[。.]?$/u.test(time)) &&
        !revision.test(event) &&
        differentDays(q.days, describe(event).days));
}
// A cancellation can be scoped to another day or class. A rescheduling
// notice mentioning a new date alone can still affect the original date.
function affects(q, text) {
    if (text.includes('通知') &&
        !revision.test(text.replace(/改到/u, '')) &&
        !overlap(q.words.filter((w) => w !== '通知'), text))
        return false;
    if (text.includes('取消') && !revision.test(text.replace('取消', ''))) {
        const other = describe(text);
        if (other.days.size <= 1 && conflictsWithEvent(q.text, text))
            return false;
        const a = q.text.match(shortGroup), b = text.match(shortGroup);
        if (a?.length === 1 && b?.length === 1 && a[0].at(-1) === b[0].at(-1) && a[0] !== b[0])
            return false;
    }
    // Incidental phrases do not describe the amended action. Explicit
    // corrections and withdrawals never receive this exception.
    return (revision.test(text.replace(/改成|改为|取消/gu, '')) ||
        overlap(q.words, text.replace(/出发前|工作人员|[几零一二两三四五六七八九十百千\d]个人/gu, '')) >
            0);
}
function shortlist(q, sources, kind, archive, changes, ranking) {
    const changed = changes.filter((s) => overlap(q.words, s));
    if (changed.length && !archive)
        return;
    // First find the literal topic. For an indirect question the other account
    // may mention just a role or item found in one of those sources. Bound both
    // passes before doing quadratic work. Defer broad matches to normal recall.
    let hits = [
        ...new Set(sources.filter((s) => s.length <= 200 && !amendment(s) && overlap(q.words, s))),
    ];
    // Empty indicates a veto. A normal passage fallback must not recover the
    // same stale pair after a cancellation or a correction.
    if (changed.some((s) => affects(q, s)))
        return hits.length >= 2 ? 'veto' : undefined;
    if (archive && hits.length > 12) {
        // Very frequent terms are poor anchors. Never take an arbitrary first
        // twelve records or let a later write break a tie.
        q.words = q.words.filter((w) => hits.filter((s) => s.includes(w)).length <= 12);
        hits = hits.filter((s) => overlap(q.words, s));
    }
    const strong = new Set(archive ? hits.filter((s) => overlap(q.words, s) >= 2) : []);
    if (strong.size > 12)
        return;
    const seeds = strong.size < (ranking && hits.length > 12 ? 1 : 2)
        ? hits
        : hits.filter((s) => {
            if (strong.has(s))
                return true;
            // A two-character item may be the only connection to a later purchase.
            if (kind !== 'quantity')
                return false;
            if (quantified(s) && change.test(s) && /剩|还有/u.test(q.text))
                return true;
            const item = countedItem.exec(s)?.[1];
            return item && q.text.includes(item);
        });
    if (!seeds.length || seeds.length > 12)
        return;
    // An indirect source must link to one account. Combining a common word
    // from each of two unrelated accounts creates a spurious connection.
    // “原来有” and “把剩下” can introduce unrelated inventories.
    const links = seeds.map((s) => describe(s).words.filter((w) => (!archive || !q.words.includes(w)) &&
        (kind !== 'quantity' || !/原来|来有|把剩|剩下/u.test(w))));
    const best = ranking && kind === 'identity' ? Math.max(...seeds.map((s) => overlap(q.words, s))) : 0;
    const unique = new Set(best < 2
        ? []
        : seeds
            .filter((s) => overlap(q.words, s) === best)
            .flatMap((s) => [
            ...distinctLinks(sharedClues(s, q.text), sources.filter((row) => row !== s)),
        ]));
    // A named work or person reached through a first link can carry the
    // only mention of the answer. Nominate it before the normal safety cuts.
    if (best >= 2) {
        const anchors = seeds.filter((s) => overlap(q.words, s) === best);
        if (anchors.length <= 2)
            for (const link of linkedSources(q.text, anchors, sources))
                unique.add(link);
    }
    // A named assignment can be the only occurrence of a group in the
    // question's neighbourhood. Admit its unique roster entry to ranking,
    // subject to all the same date, withdrawal and visibility checks.
    if (ranking && kind === 'identity') {
        for (const seed of strong) {
            const labels = seed.match(shortGroup);
            if (labels?.length !== 1 || changes.some((s) => s.includes(labels[0])))
                continue;
            const matches = sources.filter((s) => s !== seed && s.includes(labels[0]));
            if (matches.length === 1)
                unique.add(matches[0]);
        }
    }
    const linked = (s) => {
        if (unique.has(s))
            return true;
        if (archive && strong.size >= 2 && kind === 'quantity') {
            // A dated measurement can share just one topic word, plus the item
            // named in a stronger account. Keep it through the twelve-row cut.
            return (ranking &&
                q.days.size === 1 &&
                quantified(s) &&
                overlap(q.words, s) > 0 &&
                describe(s).days.has([...q.days][0]) &&
                links.some((words) => overlap(words, s) > 0));
        }
        return links.some((words) => {
            let needed = archive ? 2 : 1;
            for (const word of words)
                if (s.includes(word) && --needed === 0)
                    return true;
            return false;
        });
    };
    return { seeds, linked };
}
// The wider view is only for a private archive. Keep the original selection
// contract for callers that require a unique pair, including online fallback.
export function evidencePair(question, sources) {
    return selectSources(question, sources, false);
}
export function selectSources(question, sources, extended, mode = 'local', complete) {
    const kind = reasoningTask(question);
    if (!kind ||
        sources.length < 2 ||
        question.length > 120 ||
        !safeSource(question) ||
        revision.test(question) ||
        /假设|如果|授权|建议|帮我发|原话|之前的|以前的|对比|分别|上一次/u.test(question))
        return;
    if (/上次|上回/u.test(question))
        return;
    const q = describe(question);
    const elapsed = kind === 'duration';
    const shortage = kind === 'quantity' &&
        /(?:缺|差)(?:多少|几)(双|件|个|套|份|张|箱|包|盒|本|支|瓶)/u.exec(question)?.[1];
    const comparison = elapsed && /实际.{0,20}比(?:原|预[计定])?计划/u.test(question);
    if (elapsed && schedule.test(question) && !comparison)
        return;
    const vehicle = elapsed && /等(?:候)?(?:那[辆班趟])?(\p{Script=Han}{1,5}车)/u.exec(question)?.[1];
    const joint = extended && q.days.size === 2 && /都|也|同时|共同|既|两天/u.test(question);
    if (!q.words.length || (q.days.size > 1 && !joint))
        return;
    const archive = extended && sources.length > 12;
    const changes = sources.filter((s) => amendment(s) && !otherDayChange(q, s));
    // A venue-only amendment explicitly retaining the time needs both
    // quotes. A second matching schedule or withdrawal makes it ambiguous.
    if (extended && kind === 'time') {
        const relevant = changes.filter((s) => overlap(q.words, s));
        const notice = relevant.find((s) => /(?:点|址|场地|位置)(?:改|调整)到[^。，,；;]{1,18}[，,]时间(?:照旧|不变)[。.]?$/u.test(s));
        if (notice) {
            const shared = q.words.filter((w) => notice.includes(w));
            const bases = sources.filter((s) => clock.test(s) && overlap(shared, s) === shared.length);
            if (relevant.length === 1 &&
                statement(notice) &&
                !revision.test(notice.replace(/(?:改|调整)到/u, '')) &&
                !clock.test(notice) &&
                shared.length >= 2 &&
                bases.length === 1 &&
                statement(bases[0]) &&
                !amendment(bases[0]) &&
                !otherOccurrence(question, bases[0]) &&
                !sources.some((s) => /撤回|失效/u.test(s) && overlap(shared, s)) &&
                sameEvent([question, notice, bases[0]]))
                return [sources.indexOf(bases[0]), sources.indexOf(notice)];
            return [];
        }
    }
    const ranking = archive && mode === 'rank';
    const pool = shortlist(q, sources, kind, archive, changes, ranking);
    if (!pool)
        return;
    if (pool === 'veto')
        return [];
    const { seeds, linked } = pool;
    // Both days of an intersection or both endpoints of a wait are required.
    if (ranking && (joint || vehicle))
        return;
    const seen = new Set();
    let rows = sources
        .map((text, id) => {
        if (seen.has(text) || amendment(text))
            return;
        seen.add(text);
        if (!seeds.includes(text) &&
            !(ranking &&
                text.length <= 200 &&
                (overlap(q.words, text) ||
                    (kind === 'identity' && seeds.some((seed) => namesActor(seed, text))))) &&
            ((!extended && kind !== 'identity') || text.length > 200 || !linked(text)))
            return;
        if (!statement(text) &&
            !(kind === 'quantity' &&
                /分摊|平摊|均摊|付款|实付|花费/u.test(question) &&
                partialRefund(text)))
            return;
        if (/提[议案](?:已|已经)?撤回/u.test(text))
            return;
        const row = describe(text);
        if (otherOccurrence(question, text))
            return;
        if (/上次|上回/u.test(text) &&
            !(ranking &&
                kind === 'quantity' &&
                !q.days.size &&
                /钱|费用|多少元|花了多少/u.test(question) &&
                overlap(q.words, text) >= 2))
            return;
        if (row.days.size > 1 && !(ranking && kind === 'quantity' && intervalRecord(q, row)))
            return;
        if (!compatible(q, row))
            return;
        if ((kind === 'quantity' ? otherStock(text) : anotherEvent.test(text)) ||
            differentTraveller(question, text))
            return;
        if (kind === 'quantity' &&
            /这[回次单笔].{0,20}(?:平摊|均摊|分摊)/u.test(question) &&
            !/另一|两家|几家|各家|一起算/u.test(question) &&
            /另一家/u.test(text))
            return;
        if (past.test(text) &&
            !past.test(question) &&
            !(ranking && kind === 'identity' && seeds.some((seed) => namesActor(seed, text, true))))
            return;
        // A trailer being cut from a recording is not a scheduled event.
        if (elapsed &&
            !comparison &&
            schedule.test(text.replace(/片尾(?:是|的)?(?:下期|下集)?预告片?/u, '')))
            return;
        if (comparison && !duration.test(text) && !clock.test(text))
            return;
        if (shortage &&
            !text.includes(shortage) &&
            !(ranking &&
                /人|名|位/u.test(text) &&
                seeds.some((s) => s.includes(shortage) && /每[人位]|人手|一人/u.test(s))))
            return;
        if ((kind === 'identity' || vehicle) && q.shift && row.shift && q.shift !== row.shift)
            return;
        if ((kind === 'time' || kind === 'duration') &&
            /我/u.test(question) &&
            /他[在是于]|她[在是于]|朋友|同事|别人/u.test(text))
            return;
        return { ...row, id, hits: overlap(q.words, text) };
    })
        .filter((r) => !!r);
    if (ranking && rows.length > 12) {
        // The semantic pass also considers weak literal matches. If those fill
        // the pool, retain the original anchors and explicit links as a group.
        // Never choose the first twelve by insertion order.
        const anchors = rows.filter((r) => seeds.includes(r.text) || (kind === 'identity' && seeds.some((s) => namesActor(s, r.text))));
        const connected = rows.filter((r) => anchors.includes(r) || linked(r.text));
        rows = connected.length > 12 ? anchors : connected;
    }
    if (rows.length > 12 || rows.length < 2)
        return;
    if (kind === 'quantity') {
        // A weak match such as "students" in other courses cannot decide
        // whether two well-identified records describe different sittings.
        if (archive && !q.shift && rows.some((r) => fraction.test(r.text))) {
            const specific = rows.filter((r) => r.hits >= 2);
            if (specific.length >= 2 && specific.some((r) => r.hits >= 3))
                rows = rows.filter((r) => !r.shift || r.hits >= 2);
        }
        const ratio = rows.some((r) => fraction.test(r.text));
        if (q.shift) {
            // "By evening" includes earlier contributions. "In the evening"
            // does not. A fraction still requires its own sitting's denominator.
            const period = !ratio && /总共|一共|合计|累计|总计/u.test(question)
                ? /(?:从?(早上|上午|中午|下午|傍晚))?(?:到|截至|至)(?:了)?(上午|中午|下午|傍晚|晚上)/u.exec(question)
                : null;
            const shifts = ['am', 'noon', 'pm', 'dusk', 'evening'];
            const start = period?.[1] ? shifts.indexOf(describe(period[1]).shift) : 0;
            const end = period ? shifts.indexOf(describe(period[2]).shift) : -1;
            rows = rows.filter(({ shift }) => !shift ||
                (period
                    ? start <= shifts.indexOf(shift) && shifts.indexOf(shift) <= end
                    : shift === q.shift));
        }
        // A percentage needs a denominator from the same sitting. Do not
        // fall back to a mixed pair of snippets when that link is missing.
        if (ratio && (rows.length < 2 || new Set(rows.map((r) => r.shift).filter(Boolean)).size > 1))
            return extended ? [] : undefined;
    }
    // A correction can name the connecting role rather than the object
    // asked for. Never present an uncorrected association as a complete pair.
    if (extended &&
        changes.some((s) => (/更正|记错|说错|纠正|撤销|忘掉|作废|收回/u.test(s) ||
            (kind === 'identity' && /别用|不再|更新为|改[成为]|替换/u.test(s))) &&
            rows.some((a, i) => a.words.some((w) => w !== '个人' &&
                w !== '没有' &&
                s.includes(w) &&
                rows.slice(i + 1).some((b) => b.words.includes(w))))))
        return [];
    // When stock records explicitly name the item, a movement of another
    // item at the same activity is not evidence about this balance.
    if (kind === 'quantity' && /剩下?(?:多少|几)/u.test(question)) {
        const names = rows.map((r) => countedItem.exec(r.text)?.[1]);
        const target = names.find((s) => s && s.length >= 2 && question.includes(s));
        if (target && names.filter((s) => s === target).length >= 2)
            rows = rows.filter((r, i) => !names[i] || r.text.includes(target));
    }
    // A role may have different owners on different shifts. Incidental matches
    // in a longer roster cannot establish which shift the question refers to.
    if (ranking && kind === 'identity' && rows.filter((r) => r.hits >= 2).length >= 2)
        rows = rows.filter((r) => !r.shift || r.hits >= 2);
    if (kind === 'identity' && new Set(rows.map((r) => r.shift).filter(Boolean)).size > 1)
        return;
    const cost = kind === 'quantity' && /多少元|多少钱|价格|花了多少/u.test(question);
    if (ranking)
        return rows.map((r) => r.id);
    // Prefer all operands to a high-scoring pair. Never search subsets of a
    // larger set for an equation that happens to fit.
    if (extended &&
        rows.length === 3 &&
        !changes.length &&
        complete?.(question, rows.map((r) => r.text)))
        return rows.map((r) => r.id);
    if (joint)
        return connected(q, rows.filter((r) => r.days.size && r.hits), kind);
    const anchors = kind === 'identity' ? q.words.filter((w) => rows.some((r) => r.text.includes(w))) : [];
    const pairs = [];
    for (const [i, a] of rows.entries())
        for (const b of rows.slice(i + 1)) {
            if (!compatible(a, b) || !supports(kind, a.text, b.text) || a.text === b.text)
                continue;
            if (vehicle &&
                ((a.shift && b.shift && a.shift !== b.shift) || !waitEndpoints(vehicle, a.text, b.text)))
                continue;
            if (cost && [a, b].some((r) => change.test(r.text) && !/[元钱]|单价|折扣/u.test(r.text)))
                continue;
            const shared = a.words.filter((w) => b.words.includes(w));
            const link = shared.filter((w) => !q.words.includes(w)).length;
            const hits = a.hits + b.hits;
            const topic = shared.length - link;
            // Two lists of members do not imply who performed the action. In a
            // long archive, incidental matches elsewhere may inflate the denominator.
            if (!(archive &&
                topic >= 2 &&
                link >= 2 &&
                !rows.some((r) => r.hits > Math.max(a.hits, b.hits))) &&
                3 * anchors.filter((w) => !a.text.includes(w) && !b.text.includes(w)).length >
                    anchors.length)
                continue;
            const indirect = kind === 'time' && link && a.hits && b.hits;
            if (!shared.length ||
                !hits ||
                (kind === 'identity' ? !link && topic < 2 : !topic && !indirect))
                continue;
            const dates = q.days.size ? a.days.size + b.days.size : 0;
            const title = a.titles && b.titles ? 4 : 0;
            // Two independent mentions of the same attribute, or a shared name
            // absent from the question, carry more weight than a one-sided match.
            const score = hits + 3 * topic + 2 * link + dates + title;
            if (score >= 4)
                pairs.push({ score, ids: [a.id, b.id] });
        }
    pairs.sort((a, b) => b.score - a.score);
    const pair = pairs.length && (!pairs[1] || pairs[0].score - pairs[1].score >= 2) ? pairs[0].ids : undefined;
    if (!extended || vehicle || (pair && kind !== 'quantity'))
        return pair;
    // Close identity matches can share one event. Keep all competing
    // assignments for the reader, without adding a second unrelated event.
    if (archive && kind === 'identity' && pairs.length > 1) {
        const tied = pairs.filter((p) => pairs[0].score - p.score < 2);
        const candidates = new Set(tied.flatMap((p) => p.ids));
        const cluster = rows.filter((r) => candidates.has(r.id));
        if (cluster.some((r) => tied.every((p) => p.ids.includes(r.id))) &&
            cluster.some((r) => r.hits === Math.max(...rows.map((item) => item.hits))))
            return connected(q, cluster, kind);
    }
    if (rows.length > 4 && kind === 'quantity' && rows.filter((r) => quantified(r.text)).length > 4)
        return;
    const group = connected(q, rows, kind);
    if (!group || !pair)
        return pair ?? group;
    if (group.length < 3 || !pair.every((i) => group.includes(i)))
        return pair;
    // A unique pair can still omit a later movement of the same stock.
    return rows.some((r) => group.includes(r.id) && !pair.includes(r.id) && movement(r.text))
        ? group
        : pair;
}
// Select the small, connected set around the question. Do not trim an
// ambiguous collection to four by recency or add a record just to fill a slot.
function connected(q, rows, kind) {
    const linked = (a, b) => {
        if (a === b || !(a.hits || b.hits))
            return false;
        const shared = a.words.filter((w) => b.words.includes(w));
        return shared.some((w) => q.words.includes(w)) || (shared.length >= 2 && a.hits + b.hits >= 2);
    };
    const selected = rows.filter((a) => rows.some((b) => linked(a, b)));
    if (selected.length < 2 || selected.length > 4)
        return;
    // Topic overlap alone does not supply operands. Comparisons may use
    // two measurements without an explicit increase or decrease.
    if (kind === 'quantity' && selected.filter((r) => quantified(r.text)).length < 2)
        return;
    if ((kind === 'time' || kind === 'duration') &&
        !selected.some((a, i) => selected.slice(i + 1).some((b) => supports(kind, a.text, b.text))))
        return;
    const joint = q.days.size === 2;
    if (joint && ![...q.days].every((d) => selected.some((r) => r.days.has(d))))
        return;
    if (selected.some((a) => selected.some((b) => !compatible(a, b, !joint))))
        return;
    const reached = new Set([selected[0]]);
    for (const a of reached)
        for (const b of selected)
            if (linked(a, b))
                reached.add(b);
    if (reached.size === selected.length)
        return selected.map((r) => r.id);
}
