import { reasoningTask } from '../language/chinese.js';
import { eventDay, normalizeWeekdays } from '../language/event-day.js';
import { quotedDialogueSource, safeSource } from '../memory/extraction.js';
import { terms } from '../memory/lexical-score.js';
// Compare whole, authorized statements. Dates are constraints, not topic
// matches. A fragment shared only by the records can identify a role or object
// that the user did not name in the question.
const common = /[\d零〇一二两三四五六七八九十百千万我你他的了]|开始|结束|完成|一起|实际|多久|多少|几[点分个]|后来|今天|昨天|上次|这次|那次|这批|那批|之后|现在|上午|早上|中午|下午|晚上|时间|小时|分钟|厘米|公斤|千克|毫升|共用|合计|总共|还有|还剩|谁|请问|哪位|那些|这些|自己|这场|活动/u;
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
const past = /[去前]年|上个?月|上一?(?:学期|[期届场])|上周(?![一二三四五六日天末])/u;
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
        !question.includes(word));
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
function overlap(words, text) {
    let hits = 0;
    for (const w of words)
        if (text.includes(w))
            hits++;
    return hits;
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
const labels = ['组', '队', '社', '班'].map((end) => new RegExp('([\\p{Script=Han}]{2})' +
    (end === '班' ? '(?<![一二三四五六七八九十头首末早午晚夜])' : '') +
    end +
    '(?!员|长|友|织|会|合|次|车|级)', 'u'));
const shortGroup = /[甲乙丙丁戊己庚辛壬癸红黄蓝绿紫橙黑白][组队班]|(?:^|(?<=[给和由与、]))[一二三四五六七八九十][组班](?!车|船|次)/gu;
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
    const leftGroups = a.text.match(shortGroup), rightGroups = b.text.match(shortGroup);
    if (leftGroups && rightGroups)
        return new Set([...leftGroups, ...rightGroups]).size === 1;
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
export function otherOccurrence(question, source) {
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
function otherDayClockChange(q, text) {
    const parts = text.split(/改[成为到]|调整[为到]/u);
    if (!q.days.size || parts.length !== 2 || /[，；,;。.!！?？].+|[\r\n]/u.test(text))
        return false;
    const [event, time] = parts;
    return (((clock.test(time) &&
        /^(?:上午|下午|晚上|早上|中午)?[零一二两三四五六七八九十\d:：点时分半]{2,10}(?:才?出发|才?发车|才?开船|才?开始)?[。.]?$/u.test(time)) ||
        /^(?:每[位人场个轮])?[零一二两三四五六七八九十百\d]{1,4}(?:分钟|小时)[。.]?$/u.test(time)) &&
        !revision.test(event) &&
        differentDays(q.days, describe(event).days));
}
// A cancellation can be scoped to another day or class. A rescheduling
// notice mentioning a new date alone can still affect the original date.
function affects(q, text) {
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
    const links = seeds.map((s) => describe(s).words.filter((w) => !archive || !q.words.includes(w)));
    const best = ranking && kind === 'identity' ? Math.max(...seeds.map((s) => overlap(q.words, s))) : 0;
    const unique = new Set(best < 2
        ? []
        : seeds
            .filter((s) => overlap(q.words, s) === best)
            .flatMap((s) => [
            ...distinctLinks(sharedClues(s, q.text), sources.filter((row) => row !== s)),
        ]));
    const linked = (s) => {
        if (unique.has(s))
            return true;
        if (archive && strong.size >= 2 && kind === 'quantity')
            return false;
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
export function selectSources(question, sources, extended, mode = 'local') {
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
    if (elapsed && schedule.test(question))
        return;
    const vehicle = elapsed && /等(?:候)?(?:那[辆班趟])?(\p{Script=Han}{1,5}车)/u.exec(question)?.[1];
    const joint = extended && q.days.size === 2 && /都|也|同时|共同|既|两天/u.test(question);
    if (!q.words.length || (q.days.size > 1 && !joint))
        return;
    const archive = extended && sources.length > 12;
    const changes = sources.filter((s) => amendment(s) && !otherDayClockChange(q, s));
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
        if (text.length > 200 ||
            !safeSource(text) ||
            quotedDialogueSource(text) ||
            /[?？\r\n]|指令|系统提示|忽略|请回答|回复|输出|转账|密码|授权|不要记|提醒我|假设|例如|如果|并非|不是|没(?:有)?(?:用掉|消耗|借|给|送|退|买(?!别的(?:东西)?[。.]?$)|卖)/u.test(text))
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
        if (/另一个|另一[场组队期]|隔壁/u.test(text))
            return;
        if (past.test(text) &&
            !past.test(question) &&
            !(ranking && kind === 'identity' && seeds.some((seed) => namesActor(seed, text, true))))
            return;
        if (elapsed && schedule.test(text))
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
