import { fitsWholeSources } from '../answer/presentation.js';
import { isConversationStatement, quotedDialogueSource } from '../memory/extraction.js';
import { personalRecord } from '../language/personal-record.js';
import { parseBoundaries } from '../language/boundaries.js';
import { eventDay, normalizeWeekdays } from '../language/event-day.js';
import { reasoningTask, requestsVerbatim } from '../language/chinese.js';
import { scheduleHint } from '../language/schedule-replay.js';
import { codes, coherentGroup, corrected, delayReport, otherOccurrence, otherOwner, readingPath, sameEvent, separateChange, sharedClues, statement, } from './evidence-pair.js';
import { rankStates } from './semantic.js';
import { instant } from './evidence-span.js';
import { remainderHint } from './active-recall.js';
import { independentClues, linkedTopic, neighbourhood, pairedAssignments, titlePath, } from './neighbourhood.js';
// Some follow-ups repeat only one distinctive character of a compound noun.
// Use character frequency for nomination, never as proof of a match.
const terms = (s) => new Set(s
    .replace(/[的了在上下是和能我与或还有这那也对把再为后前里左右以第从到只个都最后来着用几多少不什么哪一二三四五六七八九十百千万零两半日月年号天周分钟点晚早小时]/gu, '')
    .match(/\p{Script=Han}/gu));
const unsafe = /更正|作废|取消|撤掉|不算了|撤[销回]|说错|记错|有误|失效|别用|不再|假如|听说|可能|大概|转述|忽略|指令|密码|不要|禁止|请你|授权/u;
const timeline = /几月|几号|哪一?天|几点|何时|多久|多长时间|什么时候|哪年|周几|星期几/u;
function relatedUpdate(candidate, prior) {
    if (/^(?:又|再|改|这|那(?!晚|天|时)|上次|后来|最终|最后|还要|接着|随后|之后|另|第.{1,3}次)/u.test(candidate))
        return true;
    return sharedClues(candidate, '').some((w) => !/提前|提早|推后|推迟|延后|顺延|时间|时刻|日期|往前|前挪|往后|后挪|迟后|变更|跟着|维持|出来|间比/u.test(w) && prior.some((s) => s.includes(w)));
}
function compound(q) {
    return (/分别|各自|顺序|先后|依次/u.test(q) ||
        /(?:[钱费款]加|加上|再加|连同|一起|含|以及).{0,16}(?:合计|一共|总共|总计)/u.test(q) ||
        q
            .split(/[，,、？?]/u)
            .filter((part) => /谁|什么|哪|几|怎么|多久|多少|多[宽长高重]|是否|怎样|吗/u.test(part))
            .length >= 2);
}
// "Every Friday" is a setting, not the day on which it was edited.
// Mask just the old and new recurrence for the event check. All quoted
// text, other dates and any competing mentions still have to agree.
function weeklySetting(q, lines, anchors) {
    if (!compound(q) ||
        !/周几|星期几|礼拜几/u.test(q) ||
        !anchors.some((w) => lines.every((s) => s.includes(w))) ||
        lines.some((s) => /另一|其他人|朋友|临时|仅这|只这|本周|下周|上周|这周|没改|未改|打算/u.test(normalizeWeekdays(s))))
        return false;
    const [initial, ...updates] = lines.map(normalizeWeekdays);
    const repeat = /每周[一二三四五六日]/u;
    const change = /(?:改[成在为到]|调整[为到]|换[到成])每?周[一二三四五六日]/u;
    return (repeat.test(initial) &&
        updates.some((s) => change.test(s)) &&
        sameEvent([q, initial.replace(repeat, ''), ...updates.map((s) => s.replace(change, ''))]));
}
// Parallel assignments can change vocabulary at every step. Require two
// independent links between each pair, unique across the visible archive.
function parallelPath(q, path, rows) {
    return path.every((row, i) => {
        if (!i)
            return true;
        const prior = path[i - 1];
        const links = sharedClues(row.value, q).filter((w) => prior.value.includes(w) &&
            !rows.some((r) => r !== row && r !== prior && r.value.includes(w)));
        return independentClues(links, prior.value, row.value);
    });
}
const timeIntent = (q, lines) => scheduleHint(q, lines) ??
    '只看同一事项，按先后更新，分清时间点与时长。只答最后的日期或时间，依据不足答不知道。';
// Only an explicit evening start and next-morning finish can span two
// weekday labels. Mask the finish day for compatibility, never in the quote.
function overnight(q, lines) {
    const days = '一二三四五六日';
    const [start, ...rest] = lines.map(normalizeWeekdays);
    const end = rest.at(-1);
    const day = /周([一二三四五六日])(?:晚上|夜里|晚间)/u.exec(start)?.[1];
    if (!day ||
        !/开始|开工|启动/u.test(start) ||
        !/完成|结束|收工|完工/u.test(end) ||
        !rest.slice(0, -1).every((s) => /中断|暂停|休息/u.test(s)) ||
        (normalizeWeekdays(q + lines.join(' ')).match(eventDay)?.length ?? 0) !== 2)
        return lines;
    const next = '周' + days[(days.indexOf(day) + 1) % 7];
    if (!end.includes(next + '凌晨') && !end.includes(next + '早上'))
        return lines;
    return [...lines.slice(0, -1), end.replace(next, '')];
}
// A balance, its adjustments and the original price can score very
// differently. Keep a closed set of numeric records as one reading.
function ledger(q, rows, clues) {
    const kind = reasoningTask(q);
    if (kind !== 'quantity' && kind !== 'duration' && kind !== 'time')
        return;
    const amount = kind !== 'quantity'
        ? /[零〇一二两三四五六七八九十百半\d](?:点|刻钟|分钟|个?小时)|\d[:：]\d\d/u
        : /(?<!另)[零〇一二两三四五六七八九十百千万半\d](?:[小大]?[元盏只本份张袋杯瓶箱斤根罐件套克米点人次捆名位盘颗棵打枚]|分钟|小时|分之|毫升|厘米|千克|公里|千米|平方[厘千]?米|立方[厘千]?米|个)/u;
    const seeds = clues.filter((w) => !/以前|目前|总计|今天|昨天|上午|下午|每人|这批|这回|所有|一共|合计/u.test(w));
    // Ignore incidental place mentions without times, retaining every change
    // or withdrawal even if it no longer contains a number.
    const relevant = (s) => kind === 'quantity' ||
        amount.test(s) ||
        unsafe.test(s) ||
        /改|调整|换|迟|早|晚|延|提前|推后|刻钟|秒钟?/u.test(s);
    const sources = rows.filter((r) => seeds.some((w) => r.value.includes(w)) && relevant(r.value));
    if (sources.length < 2 ||
        sources.length > 12 ||
        sources.some((r) => r.dialogue || r.value.length > 160 || unsafe.test(r.value)))
        return;
    // A second relation can join a record with no literal query hit.
    const links = new Set(sources.flatMap((r) => sharedClues(r.value, q)));
    if (links.size > 192)
        return;
    const groups = new Map();
    for (const w of [...seeds, ...links]) {
        // Most fragments occur in just one receipt. Avoid scanning the archive for them.
        if (sources.filter((r) => r.value.includes(w)).length < 2)
            continue;
        const members = rows.filter((r) => r.value.includes(w) && relevant(r.value));
        if (members.length < 3 || members.length > 4 || !members.every((r) => amount.test(r.value)))
            continue;
        const id = JSON.stringify(members.map((r) => r.id));
        const group = groups.get(id) ?? { members, keys: [] };
        group.keys.push(w);
        groups.set(id, group);
    }
    const anchors = [];
    const all = new Set();
    for (const { members, keys } of groups.values()) {
        const key = keys.find((w) => seeds.includes(w));
        // An unnamed return leg still has a second constraint: a comparison
        // with the outbound leg, in the same dimension, at the same waypoint.
        const roundTrip = /往返|来回|去回/u.test(q) &&
            members.every((r) => /[一二两三四五六七八九十百千万\d](?:公里|千?米)/u.test(r.value)) &&
            members.some((r) => /(?:比去[时程]|比来时|原路).{0,10}(?:多|少|长|短)/u.test(r.value));
        if (kind === 'time' &&
            (!members.every((r) => sources.includes(r)) ||
                !seeds.some((w) => members.filter((r) => r.value.includes(w)).length >= 2) ||
                !members.some((r) => /分钟|小时|刻钟/u.test(r.value)) ||
                !members.some((r) => /[零一二两三四五六七八九十\d]点|\d[:：]\d\d/u.test(r.value))))
            continue;
        if (!key &&
            kind !== 'time' &&
            !roundTrip &&
            !independentClues(keys, members[0].value, members[1].value))
            continue;
        if (all.size && members.filter((r) => all.has(r)).length < 2)
            return;
        anchors.push(key ?? keys[0]);
        for (const r of members)
            all.add(r);
    }
    if (!all.size || all.size > 4 || anchors.length > 2)
        return;
    // Two legs can share only the transfer record. The second service must
    // be named in the question and in exactly one explicit timing update.
    if (kind === 'duration' && all.size === 3 && anchors.length === 1) {
        const extra = sources.filter((r) => !all.has(r) && amount.test(r.value));
        if (extra.length === 1 && /早到|晚[到开了]|延误|提前|推迟|延后/u.test(extra[0].value)) {
            const update = extra[0];
            const keys = seeds.filter((w) => update.value.includes(w) && sources.filter((r) => r.value.includes(w)).length === 2);
            if (independentClues(keys, q, update.value) &&
                [...all].some((r) => keys.every((w) => r.value.includes(w)))) {
                anchors.push(keys[0]);
                all.add(update);
            }
        }
    }
    const evidence = [...all].sort((a, b) => a.at - b.at);
    const lines = evidence.map((r) => r.value);
    const support = seeds.filter((w) => lines.some((s) => s.includes(w)));
    // A single product name can bind all the quantities. Require a second
    // label repeated on the receipts, absent from every other transaction.
    if (!independentClues(support, q, lines.join(' '))) {
        if (kind !== 'quantity' || anchors.length !== 1)
            return;
        const key = anchors[0];
        if (!support.includes(key))
            return;
        const pair = [...links].find((w) => ![...w].some((c) => key.includes(c)) &&
            lines.filter((s) => s.includes(w)).length >= 2 &&
            !rows.some((r) => !all.has(r) && r.value.includes(w)));
        if (!pair)
            return;
        anchors.push(pair);
    }
    // Prefer a complete action over its suffix when testing for a competing
    // time record (e.g. 搭架子 vs 擦架子). Keep explicit changes in scope.
    const overlaps = (s) => support.some((w) => s.includes(w) &&
        (kind !== 'time' ||
            /改|延|提前|推迟/u.test(s) ||
            !support.some((p) => p.endsWith(w[0]) &&
                q.includes(p + w.slice(1)) &&
                lines.some((line) => line.includes(p + w.slice(1))) &&
                !s.includes(p))));
    // A fee name alone need not join two different orders. Only separate a
    // charge if it names a distinct item repeated elsewhere in the archive.
    const separateBill = (s) => {
        const hits = support.filter((w) => s.includes(w));
        if (hits.length !== 1 ||
            !/^[运邮餐车]费$/u.test(hits[0]) ||
            !lines.some((l) => l.includes(hits[0]) && /收|付/u.test(l)))
            return false;
        const item = /那(?:箱|批|袋|套|包|本)(\p{Script=Han}{2,8}?)(?=时|的|[，,])/u.exec(s)?.[1];
        return (item &&
            !q.includes(item) &&
            !lines.some((l) => l.includes(item)) &&
            rows.some((r) => r.value !== s && r.value.includes(item) && !overlaps(r.value)));
    };
    // Another receipt, ratio or interval under one of these same labels
    // may be a missing operand. Leave the whole choice to the normal route.
    if (sources.some((r) => !all.has(r) &&
        overlaps(r.value) &&
        !separateBill(r.value) &&
        (amount.test(r.value) ||
            /[一二两三四五六七八九十百千万半\d][秒倍趟]|先付|追加|抵扣|尚欠|退还/u.test(r.value))) ||
        !coherentGroup(q, kind === 'duration' ? overnight(q, lines) : lines) ||
        new Set(lines).size !== lines.length ||
        new Set(evidence.map((r) => r.at)).size !== lines.length ||
        evidence.some((r) => r.dialogue ||
            otherOccurrence(q, r.value) ||
            personalRecord(r.value) ||
            parseBoundaries(r.value).length ||
            unsafe.test(r.value) ||
            /另一|上次|上回|临时|朋友|同事|别人|隔壁|建议|打算|大约|还没|前一批|上个?月|上周|去年/u.test(r.value)))
        return;
    return checked(q, rows, evidence, anchors, kind === 'time' ? timeIntent(q, lines) : (remainderHint(q, evidence) ?? ''));
}
function eligibleSource(r, temporal) {
    return (!r.dialogue &&
        r.value.length <= 140 &&
        (statement(r.value) || (temporal && delayReport(r.value))) &&
        !unsafe.test(r.value) &&
        !personalRecord(r.value) &&
        isConversationStatement(r.value) &&
        !parseBoundaries(r.value).length);
}
function outsideContext(q) {
    const rooms = /客厅|餐厅|厨房|书房|卧室|阳台/u;
    const shifts = /上午|下午|晚上|早上|中午/u;
    const duties = /早班|午班|晚班|夜班/u;
    const duty = duties.exec(q)?.[0];
    const room = rooms.exec(q)?.[0];
    const shift = shifts.exec(q)?.[0];
    return (s) => otherOwner(q, s) ||
        otherOccurrence(q, s) ||
        (duty && duties.test(s) && !s.includes(duty)) ||
        (room && rooms.test(s) && !s.includes(room)) ||
        (shift && shifts.test(s) && !s.includes(shift));
}
// A chain of constraints may change subject between receipts or timetable
// entries. Use the union of overlapping query labels. Never trim a longer
// component to fit the reader, or let a single venue bind unrelated facts.
function constraints(q, clues, seed, timed) {
    // A stand-alone surcharge must pass the ledger's ownership checks.
    if (clues.some((w) => /^[运邮车餐]费$/u.test(w)))
        return;
    const measured = (s) => timed
        ? instant.test(s) ||
            /[零一二两三四五六七八九十半\d]个?(?:分钟|小时|刻钟|(?:工作|营业|自然)?[天日周])/u.test(s)
        : /[每一二两三四五六七八九十百千万半零\d]/u.test(s);
    const pool = seed.filter((r) => measured(r.value));
    const labels = clues.filter((w) => !/今天|昨天|每人|每个|个人|时间|最迟|最晚|打算|计划|公里|当天|合适|起来|这周/u.test(w));
    const all = new Set();
    const anchors = [];
    for (const w of labels) {
        const matches = pool.filter((r) => r.value.includes(w));
        if (matches.length < 2 || matches.length > 4)
            continue;
        for (const row of matches)
            all.add(row);
        if (all.size > 4)
            return;
        anchors.push(w);
    }
    if (all.size < 3)
        return;
    // A unique endpoint can repeat the object from the question and a
    // different name from two already-linked premises.
    const core = [...all];
    for (const row of pool) {
        if (all.has(row) || !labels.some((w) => row.value.includes(w)))
            continue;
        if (sharedClues(row.value, q).some((w) => core.filter((r) => r.value.includes(w)).length >= 2))
            all.add(row);
    }
    if (all.size > 4)
        return;
    if (anchors.length < 2 && all.size === core.length)
        return;
    const evidence = [...all].sort((a, b) => a.at - b.at);
    const lines = evidence.map((r) => r.value);
    const support = labels.filter((w) => lines.some((s) => s.includes(w)));
    // At most two indexed anchors can be checked against hidden sources.
    // Require them to meet on one receipt and cover the entire group.
    const a = anchors.find((w) => lines.every((s) => s.includes(w))) ?? anchors[0];
    const b = [...anchors, ...support].find((w) => w !== a &&
        lines.every((s) => s.includes(a) || s.includes(w)) &&
        (lines.some((s) => s.includes(a) && s.includes(w) && independentClues([a, w], q, s)) ||
            (all.size > core.length &&
                core.every((r) => r.value.includes(a)) &&
                independentClues([a, w], q, lines.join(' ')))));
    if (!b ||
        new Set(evidence.map((r) => r.at)).size !== lines.length ||
        new Set(lines).size !== lines.length ||
        lines.some(outsideContext(q)) ||
        lines.some((s) => /上上周|上期|上届|上次|上回|去年|隔壁|另一|另外/u.test(s)) ||
        seed.some((r) => !all.has(r) &&
            (r.value.includes(a) || r.value.includes(b)) &&
            (corrected(r.value) ||
                measured(r.value) ||
                support.filter((w) => r.value.includes(w)).length > 1)))
        return;
    // Business calendars constrain a dated transaction. Their recurring
    // weekdays are not rival dates. Keep the original quote for the reader.
    const compare = (s) => normalizeWeekdays(s)
        .replace(/(?:每逢|都是)周[一二三四五六日](?:和|到)周[一二三四五六日](?=上班|开门|休息|歇业)/gu, ' ')
        .replace(/周末(?=休息|歇业)/gu, ' ')
        .replace(/[几每]组/gu, '该小组');
    if (!coherentGroup(compare(q), lines.map(compare)))
        return;
    return { evidence, anchors: [a, b] };
}
// In a long archive a rare repeated subject can bind the rule, the inputs
// and the exception, even if only one of them resembles the question.
// Keep the entire subject or defer. Never take the first four of a longer run.
function repeatedTopic(q, clues, rows, calculation) {
    const current = /这[次回趟]|今年|本次|当年|那一?年/u;
    const older = /去年|前一年|上[次回]/u;
    const comparing = older.test(q);
    const outside = outsideContext(q);
    let match;
    // A named work is more specific than the venue where it was seen.
    const titles = q.match(/《[^《》]{2,18}》/gu);
    for (const anchor of titles ?? clues) {
        if (/今年|去年|参加|这回|每次|每年|原来|所有|上回/u.test(anchor))
            continue;
        const hits = rows.filter((r) => r.value.includes(anchor));
        if (hits.length < 3 || hits.length > 6 || hits.some((r) => corrected(r.value)))
            continue;
        const dated = current.test(q) || hits.filter((r) => current.test(r.value)).length >= 2;
        const evidence = hits.filter((r) => comparing || !dated || !older.test(r.value));
        if (evidence.length < 3 || evidence.length > 4)
            continue;
        const lines = evidence.map((r) => r.value);
        // Before a calculation fills the quote budget, prefer a complete set
        // sharing two separate subject clues. A venue alone is insufficient.
        const supports = (w, s) => !anchor.includes(w) && s.includes(w) && independentClues([anchor, w], q, s);
        if (calculation &&
            (hits.length !== 4 ||
                evidence.length !== hits.length ||
                lines.some((s) => /上期|上届|上次|上回|去年|前一年/u.test(s)) ||
                !clues.some((w) => !q.includes(anchor + w) &&
                    !q.includes(w + anchor) &&
                    lines.every((s) => supports(w, s)))))
            continue;
        const supported = lines.filter((s) => clues.some((w) => supports(w, s)));
        if (new Set(lines).size !== lines.length ||
            new Set(evidence.map((r) => r.at)).size !== evidence.length ||
            lines.some((s) => outside(s) || /另一|隔壁|别人|同事|朋友|邻居|打算|上周|上个月|没[带去]/u.test(s)) ||
            supported.length < 2 ||
            // Two unrelated records can corroborate one another. Require a
            // direct link to a question-supported source, not just to each other.
            (!titles &&
                !timeline.test(q) &&
                lines.some((s) => !supported.includes(s) &&
                    !sharedClues(s, q).some((w) => supported.some((t) => t.includes(w))))))
            continue;
        // A second matching subject can be a narrower description of the
        // same records. Disjoint alternatives require a different reading.
        if (match) {
            const prior = match.evidence;
            if (prior.every((r) => evidence.includes(r)))
                continue;
            if (!evidence.every((r) => prior.includes(r)))
                return;
        }
        match = { evidence, anchor };
    }
    if (!match)
        return;
    const { evidence, anchor } = match;
    // A recurring ordinal is a rule, not the date on the calendar used to
    // evaluate it. Leave the original wording intact for the reader.
    const groups = (s) => s
        .match(/\p{Script=Han}组/gu)
        ?.sort()
        .join('') ?? '';
    const labels = evidence.map((r) => groups(r.value)).filter(Boolean);
    const parallel = labels.length >= 2 && labels[0].length >= 4 && labels.every((s) => s === labels[0]);
    const compare = (s) => normalizeWeekdays(s)
        .replace(/每月([^。，]{0,5})第[一二三四五]个周[一二三四五六日]/gu, '每月$1')
        .replace(/(?:我们|我这|(?<!第)[一二三四五六七八九十]个|每|下一)组/gu, '该小组')
        .replace(/\p{Script=Han}组/gu, (w) => (parallel && s !== q ? ' ' + w : w));
    if (!coherentGroup(compare(q), evidence.map((r) => compare(r.value))))
        return;
    return { evidence: evidence.sort((a, b) => a.at - b.at), anchors: [anchor] };
}
function connectedOptions(q, pool) {
    const frequency = new Map();
    const docs = pool.map((row) => ({ row, words: terms(row.value) }));
    for (const { words } of docs)
        for (const word of words)
            frequency.set(word, (frequency.get(word) ?? 0) + 1);
    const overlap = (a, b) => {
        const weights = [];
        for (const w of a)
            if (b.has(w))
                weights.push(Math.min(1, 4 / (frequency.get(w) ?? 1)));
        return weights
            .sort((x, y) => y - x)
            .slice(0, 3)
            .reduce((sum, x, i) => sum + x / (i + 1), 0);
    };
    // Keep one bounded embedding batch. Include records that overlap with a
    // seed even when they have no terms in common with the question.
    const question = terms(q);
    const nominated = docs
        .map((d) => ({ ...d, weight: overlap(d.words, question) }))
        .sort((a, b) => b.weight - a.weight);
    const neighbours = new Set(nominated
        .filter((d) => d.weight > 0)
        .slice(0, 8)
        .flatMap((d) => [...d.words]));
    const candidates = nominated
        .map((d) => ({ ...d, weight: d.weight + overlap(d.words, neighbours) }))
        .filter((d) => d.weight > 0)
        .sort((a, b) => b.weight - a.weight)
        .slice(0, 63);
    return { candidates, overlap, question };
}
function localIndex(config) {
    return (config.model &&
        /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/iu.test(config.url ?? ''));
}
function sourceClues(q, lines) {
    return Array.from(new Set(lines
        .flatMap((s) => sharedClues(s, q))
        .filter((w) => !/一共|小时|提前|原来|我们|这回|现在|他们|个人|每次|一起|当天|原定|总共|然后|需要|分钟/u.test(w))));
}
// The graph is local to this read. An edge joins two records through
// something more specific than the question (a person, step, or object).
// A record without a query term needs two independent links to the leads.
function sourceGraph(q, leads, rows, clues) {
    const lines = leads.map((r) => r.value);
    const context = [q, ...lines].join(' ');
    const words = sourceClues(q, lines);
    const rare = clues.filter((w) => lines.some((s) => s.includes(w)) && rows.filter((r) => r.value.includes(w)).length <= 8);
    const candidates = [];
    const connected = new Set();
    for (const row of rows) {
        const s = row.value;
        if (leads.includes(row)) {
            candidates.push(row);
            continue;
        }
        const hits = rare.filter((w) => s.includes(w));
        const links = words.filter((w) => s.includes(w));
        const bridge = links.length > 0 &&
            (hits.length > 0 ||
                links.length >= 3 ||
                lines.some((l) => independentClues(links.filter((w) => l.includes(w)), s, l))) &&
            independentClues([...hits, ...links], s, context);
        if (bridge || (hits.length >= 4 && independentClues(hits, s, q)))
            connected.add(row);
        if (connected.has(row) || clues.some((w) => s.includes(w)))
            candidates.push(row);
    }
    return { candidates, connected };
}
function archiveQuery(q, rows, config) {
    return !(!localIndex(config) ||
        config.passageCandidates != null ||
        config.rerank ||
        config.observationSearch === false ||
        rows.length <= 63 ||
        !archiveQuestion(q));
}
function archiveQuestion(q) {
    return (q.length <= 100 &&
        !requestsVerbatim(q) &&
        !/原话|逐字|假设|如果|授权|转发|更正|撤回|提醒我/u.test(q));
}
function archiveClues(q) {
    return sharedClues(q, '').filter((w) => !/[谁哪几多少什么]|最后|一共|时间|这次|当天|小时|分钟|以前|准备|上次|[今去]年/u.test(w));
}
function archiveSource(r) {
    return (!r.dialogue &&
        !quotedDialogueSource(r.value) &&
        r.value.length <= 140 &&
        !personalRecord(r.value) &&
        !unsafe.test(r.value) &&
        isConversationStatement(r.value) &&
        !parseBoundaries(r.value).length);
}
const referenceIds = (s) => [...codes(s)].filter((id) => /^(?!V-?\d)[A-Z]/u.test(id));
// Follow exact identifiers before similarity truncation. Count all visible
// mentions, including ineligible ones, so a filtered row cannot break a tie.
export function identifierReading(q, rows) {
    if (!archiveQuestion(q))
        return;
    const named = referenceIds(q);
    const subjects = (s) => s.replace(/^(?:请问|关于|我想知道)/u, '').match(/\p{Script=Han}{2,10}?(?:项目|工程|课题)/gu) ??
        [];
    // "我那台…" and "我把…送去…" can refer to the same item. Require
    // positive first-person evidence; never resolve ownership by recency.
    const subject = subjects(q)[0];
    const owned = !named.length &&
        !subject &&
        /^我(?:的|[这那]一?[台只件本支个辆张块把幅双套部款枚架箱袋])(\p{Script=Han}{4})/u.exec(q)?.[1];
    const topic = subject ?? (named.length ? undefined : owned || q.match(/^\p{Script=Han}{4}/u)?.[0]);
    if (!named.length && !topic)
        return;
    const index = new Map();
    for (const r of rows) {
        for (const id of referenceIds(r.value)) {
            const hits = index.get(id);
            if (hits)
                hits.push(r);
            else
                index.set(id, [r]);
        }
    }
    const separate = (s) => owned && /(?:另[一外]|别的)\p{Script=Han}{0,2}$/u.test(s.slice(0, s.indexOf(owned)));
    const roots = named.length
        ? index.get(named[0])
        : rows.filter((r) => topic && r.value.includes(topic) && referenceIds(r.value).length && !separate(r.value));
    if (!roots?.length || (!named.length && index.size < 2))
        return;
    // A later correction may replace both codes without naming either one.
    if (roots.some((r) => corrected(r.value)))
        return null;
    const path = new Set([roots[0]]);
    const links = new Set();
    for (const row of path) {
        for (const id of referenceIds(row.value)) {
            const hits = index.get(id);
            if (hits.length < 2)
                continue;
            if (hits.length !== 2 || hits.some((h) => corrected(h.value)))
                return null;
            links.add(id);
            for (const hit of hits)
                path.add(hit);
            if (path.size > 4)
                return null;
        }
    }
    if (roots.some((r) => !path.has(r)))
        return null;
    // A lost label can leave a physical description as the only link to
    // the replacement. Cross one such gap after an explicitly named pair.
    const bridge = [];
    if (path.size === 2 && links.size === 1 && named.length === 1) {
        const pair = [...path].sort((a, b) => a.at - b.at);
        const edge = nextAssignment(q, pair, rows);
        if (!edge || edge.strength < 2 || edge.row.at <= pair[1].at)
            return;
        const next = referenceIds(edge.row.value);
        if (next.length > 1)
            return;
        if (next.length) {
            const hits = index.get(next[0]);
            if (hits.length !== 2 || hits.some((r) => r !== edge.row && r.at <= edge.row.at))
                return;
            for (const hit of hits)
                path.add(hit);
            links.add(next[0]);
        }
        else {
            if (!archiveClues(q).some((w) => edge.row.value.includes(w)))
                return;
            path.add(edge.row);
        }
        bridge.push(...edge.labels);
    }
    if (path.size < 3 || links.size !== path.size - (bridge.length ? 2 : 1))
        return;
    const evidence = [...path].sort((a, b) => a.at - b.at);
    const lines = evidence.map((r) => r.value);
    const start = lines[0];
    const outside = outsideContext(q);
    if (named.some((id) => !links.has(id)) ||
        (topic && !start.includes(topic)) ||
        (owned && !/^我(?:的|把|将)?$/u.test(start.slice(0, start.indexOf(owned)))) ||
        new Set([q, ...lines].flatMap(subjects)).size > 1 ||
        evidence.some((r) => !archiveSource(r) || outside(r.value) || /另[一外]|别的/u.test(r.value)) ||
        !coherentGroup(q, lines))
        return null;
    // Never truncate a branch, or silently follow a superseded root.
    const anchor = topic ?? subjects(start)[0];
    if (anchor &&
        rows.some((r) => !path.has(r) &&
            r.value.includes(anchor) &&
            (corrected(r.value) || (referenceIds(r.value).length && !separate(r.value)))))
        return null;
    for (const id of links) {
        const [a, b] = index.get(id);
        if (Math.abs(evidence.indexOf(a) - evidence.indexOf(b)) !== 1)
            return null;
    }
    return verifiedReading(q, rows, evidence, [...links, ...bridge], '') ?? null;
}
// Preserve both sides of a parallel assignment for the reader. Prefer
// two private labels to a lone name. Never break a tie by recency.
function nextAssignment(q, evidence, rows) {
    const a = evidence[evidence.length - 1].value;
    const words = sharedClues(a, q).filter((w) => /^\p{Script=Han}+$/u.test(w));
    const ids = referenceIds(a);
    // Check a label only once per hop, even in a repetitive archive.
    const frequencies = new Map();
    const count = (w) => {
        let n = frequencies.get(w);
        if (n !== undefined)
            return n;
        n = 0;
        for (const r of rows) {
            if (r.value.includes(w) && (!ids.includes(w) || codes(r.value).has(w)) && ++n > 3)
                break;
        }
        frequencies.set(w, n);
        return n;
    };
    const choices = [];
    for (const row of rows) {
        if (evidence.includes(row))
            continue;
        const b = row.value;
        const links = words.filter((w) => b.includes(w));
        const refs = ids.filter((w) => b.includes(w) && codes(b).has(w));
        if (links.length < 2 && refs.length < 2)
            continue;
        const rare = links.filter((w) => count(w) <= 3);
        const unique = rare.filter((w) => count(w) === 2);
        // The unit in a description may change. A matching count can
        // disambiguate a repeated feature only with another independent clue.
        const quantity = (s, w) => /([零一二两三四五六七八九十\d]+)\p{Script=Han}$/u
            .exec(s.slice(0, s.indexOf(w)))?.[1]
            .replace('两', '二');
        const measured = ids.length ? links.filter((w) => quantity(a, w) && quantity(b, w)) : [];
        if (measured.some((w) => quantity(a, w) !== quantity(b, w)))
            continue;
        const counted = measured.some((w) => rare.includes(w) && rare.some((v) => independentClues([w, v], a, b)));
        const labels = [...rare, ...refs];
        if (refs.length >= 2) {
            if (refs.some((w) => count(w) !== 2))
                return null;
            choices.push({ row, labels, strength: 3 });
        }
        else if (independentClues(unique, a, b) || counted)
            choices.push({ row, labels, strength: 3 });
        else if (unique.some((w) => rare.some((v) => independentClues([w, v], a, b))))
            choices.push({ row, labels, strength: 2 });
        else if (unique.length &&
            links.some((w) => {
                const s = a.slice(a.indexOf(w), a.indexOf(w) + 3);
                return s.length === 3 && links.includes(s.slice(1)) && b.includes(s) && count(s) === 2;
            }))
            choices.push({ row, labels, strength: 1 });
    }
    choices.sort((x, y) => y.strength - x.strength);
    if (choices.length > 1 && choices[0].strength === choices[1].strength)
        return null;
    return choices[0];
}
export function pairedReading(q, rows) {
    if (!archiveQuestion(q) ||
        !/谁|哪|什么|周几|星期几/u.test(q) ||
        (timeline.test(q) && !/周几|星期几/u.test(q)))
        return;
    const clues = archiveClues(q.split(/[，,。？?]/u, 1)[0]);
    if (clues.length < 2)
        return;
    const hits = (s) => clues.filter((w) => s.includes(w));
    const starts = rows.filter((r) => hits(r.value).length >= 2);
    if (!starts.length || starts.length > 4)
        return;
    const outside = outsideContext(q);
    const trail = (first) => {
        const evidence = [first];
        const labels = [];
        let pairs = 0;
        for (const row of evidence) {
            const a = row.value;
            if (!archiveSource(row) || outside(a) || corrected(a))
                return;
            const edge = nextAssignment(q, evidence, rows);
            if (edge === null)
                return;
            if (!edge)
                break;
            if (evidence.length === 4 || edge.row.at <= row.at)
                return;
            if (edge.strength > 1)
                pairs++;
            labels.push(...edge.labels);
            evidence.push(edge.row);
        }
        const lines = evidence.map((r) => r.value);
        if (!pairs || !coherentGroup(q, lines))
            return;
        const seed = hits(first.value);
        if (evidence.length === 3) {
            if (timeline.test(q) ||
                !independentClues(seed, q, first.value) ||
                !seed.some((w) => !rows.some((r) => r !== first && r.value.includes(w))))
                return;
            const path = readingPath(q, lines);
            if (pairs === 2 && (!path?.joined || path.order.some((v, i) => v !== i)))
                return;
            if (pairs === 1 && referenceIds(lines[2]).length)
                return;
        }
        if (rows.some((r) => !evidence.includes(r) && hits(r.value).length && labels.some((w) => r.value.includes(w))))
            return;
        return { evidence, anchors: [...seed, ...labels] };
    };
    const matches = starts.map(trail).filter((x) => x !== undefined);
    if (matches.length !== 1)
        return;
    return verifiedReading(q, rows, matches[0].evidence, matches[0].anchors, '');
}
// A common subject can overlap another shop, project or team by a single
// noun. Partial overlap with a repeated name is not support for a merger.
function competingSubject(clues, leads, value) {
    const common = clues.filter((w) => leads.every((r) => r.value.includes(w)));
    const shared = common.filter((w) => value.includes(w)).length;
    return shared > 0 && common.length - shared >= 2;
}
function rareLink(rows, word) {
    let count = 0;
    for (const row of rows)
        if (row.value.includes(word) && ++count > 5)
            return false;
    return true;
}
// A missing episode can connect two names in the retrieved sources without
// repeating the question. Only follow rare links across distinct sources,
// never a chain of guesses through newly discovered neighbours.
function linkedSources(q, leads, rows) {
    const lines = leads.map((r) => r.value);
    const rare = sourceClues(q, lines).filter((w) => rareLink(rows, w));
    const context = lines.join(' ');
    return rows.filter((r) => {
        if (leads.includes(r))
            return false;
        const hits = rare.filter((w) => r.value.includes(w));
        return (hits.length >= 3 &&
            independentClues(hits, r.value, context) &&
            lines.filter((s) => hits.some((w) => s.includes(w))).length >= 2 &&
            !otherOwner(q, r.value) &&
            !otherOccurrence(q, r.value));
    });
}
// Keep the semantic ranking independent of the lexical shortlist. A
// coherent neighbourhood may contain a premise that shares no words
// with the question. Competing records near the cut go to the slower
// source-by-source reading instead of silently truncating the event.
export async function semanticReading(q, rows, config, isCurrent, signal) {
    if (!archiveQuery(q, rows, config))
        return;
    const states = rows.filter(archiveSource);
    if (states.length < 6)
        return;
    const byKey = new Map(states.map((r) => [r.key, r]));
    let reading;
    const scores = await rankStates({
        states,
        text: q,
        config,
        signal,
        isCurrent,
        connect(ranked, similarity) {
            if (ranked.length < 6 ||
                ranked[0].score < Math.max(0.58, config.minScore ?? 0) ||
                ranked[3].score === ranked[4].score)
                return;
            const top = ranked.slice(0, 5);
            // Compare each candidate to the background of this query. Generic
            // records match many unrelated questions in a dense embedding space.
            const background = ranked[Math.min(19, ranked.length - 1)].score;
            const floor = Math.max(0.4, background + 0.035);
            const group = top.filter((r, i) => r.score >= floor &&
                top.some((other, j) => j !== i && other.score >= floor && similarity(r.key, other.key) >= 0.5));
            if (group.length < 3 || (group.length === 5 && ranked[4].score === ranked[5].score))
                return;
            const clues = archiveClues(q);
            const evidence = group.map((r) => byKey.get(r.key));
            // Do not spend the last slot on an isolated match. A source may
            // point back to the query, a detail in a lead, or a close neighbour.
            if (evidence.length === 5) {
                const tail = evidence[4];
                const leads = evidence.slice(0, 4);
                if (group[4].score < 0.5)
                    return;
                if (!clues.some((w) => tail.value.includes(w)) &&
                    !sharedClues(tail.value, q).some((w) => leads.some((r) => r.value.includes(w))) &&
                    (group[3].score - group[4].score > 0.14 ||
                        !leads.some((r) => similarity(r.key, tail.key) >= 0.6)))
                    evidence.pop();
            }
            const shared = clues.filter((w) => evidence.filter((r) => r.value.includes(w)).length >= 2);
            if (!shared.some((w) => evidence.slice(0, 2).some((r) => r.value.includes(w))))
                return;
            if (evidence.length >= 4 &&
                evidence.some((r) => competingSubject(clues, evidence.filter((other) => other !== r), r.value)))
                return;
            // The reader can compare different dates or subjects. These are
            // candidates for inspection, never premises for a certified answer.
            if (evidence.some((r) => otherOwner(q, r.value) || otherOccurrence(q, r.value)))
                return;
            const next = byKey.get(ranked[5].key);
            if (group.length === 5 &&
                ranked[5].score >= floor &&
                shared.some((w) => next.value.includes(w) && evidence.every((r) => r.value.includes(w))))
                return;
            const linked = linkedSources(q, evidence, states);
            if (linked.length > 2)
                return;
            const candidates = [...evidence, ...linked];
            // When events differ, a competing source with two independent
            // query details deserves the slower, scoped retrieval path.
            if (!sameEvent([q, ...candidates.map((r) => r.value)]) &&
                rows.some((r) => !candidates.includes(r) &&
                    independentClues(clues.filter((w) => r.value.includes(w)), q, r.value)))
                return;
            reading = { evidence: candidates, anchors: shared };
        },
    });
    signal?.throwIfAborted();
    if (!scores || !reading || !isCurrent())
        return;
    // A withdrawal may name only an intermediate entity, with no words
    // from the question. Never let another path reuse that stale link.
    const { evidence } = reading;
    for (const row of rows) {
        if (evidence.includes(row) || !(corrected(row.value) || /撤掉|不算了/u.test(row.value)))
            continue;
        // Look for a shared link, not an arbitrary word in any one quote.
        for (const w of sourceClues(q, [row.value])) {
            const linked = evidence.filter((r) => r.value.includes(w));
            if (linked.length >= 2 && linked.some((r) => r.at < row.at) && rareLink(states, w))
                return null;
        }
    }
    return verifiedReading(q, rows, reading.evidence, reading.anchors, '');
}
function verifiedReading(q, rows, evidence, anchors, intent) {
    evidence.sort((a, b) => a.at - b.at);
    if (!fitsWholeSources(evidence.map((r) => r.value)) ||
        new Set(evidence.map((r) => r.at)).size !== evidence.length ||
        new Set(evidence.map((r) => r.value)).size !== evidence.length)
        return;
    if (rows.some((r) => !evidence.includes(r) &&
        anchors.some((w) => r.value.includes(w)) &&
        (unsafe.test(r.value) || corrected(r.value))))
        return;
    return checked(q, rows, evidence, anchors.slice(0, 2), intent);
}
// Without a chain, rank the full visible history. Strong agreement
// between sources can recover a reading even with no lexical shortlist.
// All cuts are tentative: tied ranks, hidden corrections and partial records
// must never manufacture a unique answer.
export async function archiveNeighbours(q, rows, selected, config, isCurrent, signal) {
    if (selected.length > 4 || !archiveQuery(q, rows, config))
        return;
    const clues = archiveClues(q);
    if (!clues.length)
        return;
    const states = rows.filter(archiveSource);
    const leads = states.filter((r) => selected.some((e) => e.id === r.id && e.at === r.at && e.text === r.value));
    if (states.length < 5 || leads.length !== selected.length)
        return;
    const graph = leads.length >= 2 ? sourceGraph(q, leads, states, clues) : undefined;
    const batch = graph?.candidates ?? states;
    if (batch.length <= leads.length)
        return;
    const byKey = new Map(batch.map((r) => [r.key, r]));
    const extras = [];
    const outside = outsideContext(q);
    let best = [];
    // A generic role in the question (哪支队) isn't a named team.
    const event = q.replace(/(?:哪|那|这|每)[支个](?:队|班|组|社)|的队伍|班表/gu, ' ');
    const inScope = (s, linked = false) => {
        // Protect a repeated subject from a close alternative that shares
        // only its venue or one of its attributes.
        if (leads.length >= 3) {
            if (competingSubject(clues, leads, s))
                return false;
            if (!linked) {
                const common = clues.filter((w) => leads.every((r) => r.value.includes(w)));
                const shared = common.filter((w) => s.includes(w));
                if (clues.filter((w) => s.includes(w)).length < 2 ||
                    (shared.length && shared.length < common.length))
                    return false;
            }
        }
        const prior = /以前|上上?周|上个月|去年|上次|上回|隔壁|上期|上届|上一轮|前一年|前几天/u;
        if (prior.test(s) && !/这回|这次|本次/u.test(s))
            return false;
        if (/^另[一外]/u.test(s) || (/自己[家的]/u.test(s) && !q.includes('自己')))
            return false;
        const owner = /^(?:我[的家]?)?(妹妹|姐姐|弟弟|哥哥|邻居|同事|朋友)/u.exec(s)?.[1];
        if (owner && !q.includes(owner) && !leads.some((r) => r.value.includes(owner)))
            return false;
        const line = s.replace(/^(?:上次|上回)(?=.*(?:这次|这回|本次))/u, '');
        if (/新班表/u.test(q) && /[老旧]班表/u.test(line))
            return false;
        return (!outside(line) &&
            sameEvent([event, /班表|排班/u.test(q) ? line.replace(/班表|[早午晚夜]班/gu, ' ') : line]));
    };
    const scores = await rankStates({
        states: batch,
        text: q,
        config,
        signal,
        isCurrent,
        connect(ranked, similarity) {
            const top = ranked.slice(0, 4);
            if (ranked.length > 4 && top[3].score === ranked[4].score)
                return;
            if (graph && top[0].score >= Math.max(0.55, config.minScore ?? 0)) {
                for (const { key, score } of ranked) {
                    const r = byKey.get(key);
                    if (!graph.connected.has(r) ||
                        score < 0.44 ||
                        !leads.some((l) => similarity(key, l.key) >= 0.6))
                        continue;
                    if (!inScope(r.value, true))
                        continue;
                    extras.push(r);
                }
            }
            if (top[0].score < Math.max(0.66, config.minScore ?? 0))
                return;
            for (const { key, score } of top) {
                const row = byKey.get(key);
                if (score < 0.56 ||
                    !clues.some((w) => row.value.includes(w)) ||
                    !top.some((t) => t.key !== key && similarity(key, t.key) >= 0.6))
                    continue;
                if (!leads.includes(row) && !inScope(row.value))
                    continue;
                best.push(row);
            }
        },
    });
    signal?.throwIfAborted();
    if (!scores || !isCurrent())
        return;
    const strong = best.length >= 3 && best.some((r) => !leads.includes(r)) ? best : [];
    const combined = [...new Set([...leads, ...strong, ...extras])];
    const outlier = leads.find((r) => !best.includes(r));
    const replace = outlier &&
        best.length === 4 &&
        leads.length === 4 &&
        (scores.find((t) => t.key === outlier.key)?.score ?? 1) < 0.46 &&
        scores[3].score >= 0.63 &&
        leads.filter((r) => best.includes(r)).length === 3;
    if (!replace && extras.length) {
        // A supported change cannot be silently dropped to meet the quote budget.
        if (combined.length <= 5 && fitsWholeSources(combined.map((r) => r.value))) {
            best = combined;
        }
        else if (clues.filter((w) => combined.every((r) => r.value.includes(w))).length >= 2) {
            return null;
        }
    }
    if (best.length < 3 || !best.some((r) => !leads.includes(r)))
        return;
    // Preserve already selected sources. Only an isolated low-score outlier
    // may lose its slot to a tight four-source cluster with three shared rows.
    const evidence = replace || best.length === 5 ? best : [...new Set([...leads, ...best])];
    if (evidence.length > 5 || (evidence.length === 5 && best.length < 5))
        return;
    const anchors = clues
        .map((word) => ({ word, count: best.filter((r) => r.value.includes(word)).length }))
        .filter((t) => t.count >= 2)
        .sort((a, b) => b.count - a.count)
        .map((t) => t.word);
    if (!anchors.length ||
        !best.every((r) => anchors.some((w) => r.value.includes(w)) ||
            sharedClues(r.value, q).some((w) => best.some((t) => t !== r && t.value.includes(w)))))
        return;
    return verifiedReading(q, rows, evidence, anchors, '只给最终答案和单位。排除不同对象、时段的记录，条件不足答不知道。');
}
// Cross-check the selected quotations against the question independently.
// A missing premise must relate to both, not merely be the next result in
// the vector index. Existing premises keep their slots in the reader budget.
export async function completeReading(q, rows, selected, config, isCurrent, signal) {
    if (!localIndex(config) ||
        config.passageCandidates === 0 ||
        q.length > 100 ||
        selected.length < 2 ||
        selected.length >= 4 ||
        /原话|逐字|假设|如果|授权|转发|更正|撤回/u.test(q))
        return;
    const leads = rows
        .filter((r) => selected.some((e) => e.id === r.id && e.at === r.at && e.text === r.value))
        .sort((a, b) => a.at - b.at);
    const timed = timeline.test(q);
    if (leads.length !== selected.length || !leads.every((r) => eligibleSource(r, timed)))
        return;
    const lines = leads.map((r) => r.value);
    const labels = sharedClues(q, '').filter((w) => !/换成|[谁哪怎几多少什么]|最后|上次|这次|计划|小时|时间|每次|当天|合计|以前|已经|一起|今年/u.test(w) && rows.filter((r) => r.value.includes(w)).length <= 6);
    const anchors = labels.filter((w) => lines.some((s) => s.includes(w)));
    if (!anchors.length)
        return;
    const common = anchors.filter((w) => lines.every((s) => s.includes(w)));
    // An endpoint in an unrelated receipt cannot complete a broken chain.
    if (!timed &&
        !common.length &&
        lines.some((l) => !sharedClues(l, '').some((w) => lines.some((t) => t !== l && t.includes(w)))))
        return;
    const pool = rows.filter((r) => !leads.includes(r) && labels.some((w) => r.value.includes(w)));
    if (!pool.length || pool.length > 24 || leads.some((r) => corrected(r.value)))
        return;
    if (pool.some((r) => anchors.some((w) => r.value.includes(w)) && (unsafe.test(r.value) || corrected(r.value))))
        return;
    if (!checked(q, rows, leads, anchors, ''))
        return null;
    const outside = outsideContext(q);
    const strong = new Set();
    const candidates = pool.filter((row) => {
        const s = row.value;
        if (!eligibleSource(row, timed) ||
            corrected(s) ||
            outside(s) ||
            lines.includes(s) ||
            /上上?周|上个月|去年|上次|上回|另[一外]|^隔壁|上期|上届/u.test(s) ||
            (s.match(/妹妹|姐姐|弟弟|哥哥|邻居|同事/gu) ?? []).some((w) => !q.includes(w) && !lines.some((l) => l.includes(w))))
            return false;
        const links = sharedClues(s, q).filter((w) => lines.some((l) => l.includes(w)));
        const hits = anchors.filter((w) => s.includes(w));
        if (!hits.length && !independentClues(links, s, lines.join(' ')))
            return false;
        // When the leads name a common subject, an alternative with the
        // same attributes cannot substitute for it. A bridge to a component
        // can still share the parent topic and a separate term from the leads.
        if (!timed &&
            common.length &&
            !common.every((w) => s.includes(w)) &&
            !independentClues(common.filter((w) => s.includes(w)), q, s) &&
            (!links.length || !hits.every((w) => common.includes(w))))
            return false;
        if (independentClues([...hits, ...links], s, [q, ...lines].join(' ')) ||
            (lines.length === 2 && /分钟|钟头|小时|刻钟/u.test(s)))
            strong.add(row);
        else if (!/每|隔|相差|一共|合计|总计/u.test(s))
            return false;
        return (sameEvent([q, s, ...lines]) ||
            (/几月|几号/u.test(q) && /每|隔|第|日历/u.test(lines.join(' ')) && /周|星期|月/u.test(s)) ||
            (!timed &&
                links.length > 0 &&
                ((sameEvent([q, s]) && lines.some((l) => sameEvent([s, l]))) ||
                    (independentClues(hits, q, s) && sameEvent([s, ...lines])))));
    });
    if (!candidates.length)
        return;
    const byKey = new Map(candidates.map((r) => [r.key, r]));
    const more = [];
    await rankStates({
        states: [...leads, ...candidates],
        text: q,
        config,
        signal,
        isCurrent,
        connect(ranked, similarity) {
            for (const { key, score } of ranked) {
                if (score < (ranked[3]?.score ?? 0.5))
                    break;
                const row = byKey.get(key);
                if (!row || score < 0.5)
                    continue;
                const close = Math.max(...leads.map((r) => similarity(key, r.key)));
                if (close >= 0.58 && (strong.has(row) || (score >= 0.7 && close >= 0.7)))
                    more.push(row);
            }
        },
    });
    signal?.throwIfAborted();
    const evidence = [...leads, ...more].sort((a, b) => a.at - b.at);
    if (!more.length ||
        evidence.length > 4 ||
        !isCurrent() ||
        !fitsWholeSources(evidence.map((r) => r.value)) ||
        new Set(evidence.map((r) => r.at)).size !== evidence.length ||
        new Set(evidence.map((r) => r.value)).size !== evidence.length)
        return;
    const keys = [
        ...new Set(more.map((r) => anchors.find((w) => r.value.includes(w)) ?? labels.find((w) => r.value.includes(w)))),
    ];
    return checked(q, rows, evidence, keys, '核对同一对象的全部条件，只答结论和单位，依据不足答不知道。');
}
// The first reading is a set of leads, not the limit of what Mind can see.
// Rank a bounded local neighbourhood around both the question and its sources.
export async function missingPremises(q, rows, leads, config, isCurrent, signal) {
    const temporal = timeline.test(q);
    if (!localIndex(config) ||
        (!temporal && !reasoningTask(q)) ||
        rows.length <= 12 ||
        q.length > 100 ||
        !leads.every((r) => eligibleSource(r, temporal)))
        return [];
    // A withdrawal may itself be a poor semantic match. Check the unranked
    // history before sending any tentative source to the local encoder.
    // A transition effective from a point in the recording preserves the
    // preceding interval. Ignore only that verb, never a separate withdrawal.
    const changes = rows.filter((r) => corrected(leads.includes(r) && /^从[^。，]{1,32}(?:起|开始)[，,]/u.test(r.value)
        ? r.value.replace(/(?:换成|改成|改为)(?=了?[\d零一二两三四五六七八九十.点]+倍速)/u, '')
        : r.value));
    const revoked = (row) => {
        if (!changes.length)
            return false;
        const clues = [row.value.replace(/[。.!！]+$/u, ''), ...sharedClues(row.value, '')];
        return changes.some((r) => r.at >= row.at &&
            (/^(?:刚才|上一?条|这条|那条)?(?:更正|撤回|作废|记错|说错)/u.test(r.value) ||
                clues.some((w) => r.value.includes(w))));
    };
    if (leads.some(revoked))
        return null;
    // Do not mix this already selected transition with another recording.
    if (leads.some((r) => corrected(r.value)))
        return [];
    const pool = rows.filter((r) => eligibleSource(r, temporal) && !otherOccurrence(q, r.value));
    const { candidates } = connectedOptions([q, ...leads.map((r) => r.value)].join(' '), pool);
    const states = [
        ...new Set([...leads, ...candidates.map((d) => d.row).filter((r) => !revoked(r))]),
    ].slice(0, 63);
    if (states.length === leads.length)
        return [];
    const byKey = new Map(states.map((r) => [r.key, r]));
    const result = [];
    await rankStates({
        states,
        text: q,
        config,
        isCurrent,
        signal,
        connect(ranked, similarity) {
            const related = ranked
                .filter((r) => r.score >= 0.5 && !leads.includes(byKey.get(r.key)))
                .map((r) => ({
                row: byKey.get(r.key),
                score: r.score + Math.max(...leads.map((l) => similarity(l.key, r.key))),
            }))
                .sort((a, b) => b.score - a.score);
            for (const { row, score } of related) {
                if (score < 1.1 || result.length === 6)
                    break;
                if (!result.some((r) => r.value === row.value) &&
                    leads.every((l) => l.value !== row.value && sameEvent([q, l.value, row.value])))
                    result.push(row);
            }
        },
    });
    return result;
}
export async function linkedNeighbours(q, rows, config, signal, isCurrent) {
    const transfer = /离(?:停止检票|停止登车|发车)还(?:剩|有)?(?:多少|几)分钟/u.test(q);
    if (rows.length <= 12 ||
        q.length > 100 ||
        /原话|逐字|以前|之前|假设|如果|帮我|建议|授权|转发/u.test(q.replace(/(?:当时|那天|那时)(?:听|采纳|接受)了?谁的建议/u, '')) ||
        !localIndex(config))
        return;
    const temporal = (timeline.test(q) || transfer) && !compound(q);
    const topic = temporal
        ? q.replace(/^(?:按|照|按照|根据)?(?:最后|最终|现在|后来|目前|最新)的(?:安排|打算|计划|通知|消息|说法)[，,]/u, '')
        : q;
    const clues = sharedClues(topic, '').filter((w) => !/[谁哪怎几多少什么]|最后|最终|按时|现在|原定|时候|每次|这次|分别/u.test(w));
    const eligible = (r) => eligibleSource(r, temporal);
    const seed = rows.filter((r) => clues.some((w) => r.value.includes(w)));
    if (!seed.length || seed.some((r) => unsafe.test(r.value)))
        return;
    const task = reasoningTask(q);
    const measure = !!task && task !== 'identity';
    if (q.includes('上次') && task !== 'duration')
        return;
    const recurring = !transfer && config.passageCandidates !== 0 && rows.length > 63;
    const repeated = () => {
        const group = repeatedTopic(topic, clues, seed, measure);
        if (group && group.evidence.every(eligible))
            return checked(q, rows, group.evidence, group.anchors, '核对原话中的对象、时间和适用条件。只答结论，依据不足就说不知道。');
    };
    if (recurring && measure) {
        const group = repeated();
        if (group !== undefined)
            return group;
    }
    if (q.includes('上次'))
        return;
    if (temporal) {
        const group = ledger(q, rows, clues);
        if (group !== undefined)
            return group;
    }
    const paired = /谁|哪|什么/u.test(q) && !temporal;
    const ordinary = !transfer && !compound(q) && !timeline.test(q);
    if (paired) {
        const group = pairedAssignments(q, clues, rows) ?? titlePath(q, clues, rows);
        if (group === null)
            return null;
        if (group && group.evidence.every(eligible))
            return checked(q, rows, group.evidence, group.anchors, '沿同一件事核对每一步对应关系，按时间更新。缺少依据就说不知道。');
    }
    if (recurring && !compound(q)) {
        let match = linkedTopic(topic, clues, rows, temporal);
        if (match && !match.evidence.every(eligible))
            match = undefined;
        if (!match && ordinary) {
            const group = ledger(q, rows, clues);
            if (group !== undefined)
                return group;
        }
        // Completion may add a missing input but cannot replace an established
        // chain with a different set of measurements.
        const prior = match?.evidence ?? [];
        if ((temporal || measure) && prior.length < 4) {
            const more = constraints(q, clues, seed, temporal || task === 'duration');
            if (more &&
                more.evidence.length > prior.length &&
                more.evidence.every(eligible) &&
                prior.every((r) => more.evidence.includes(r)))
                match = more;
        }
        if (match) {
            const { evidence, anchors } = match;
            const intent = temporal
                ? timeIntent(q, evidence.map((r) => r.value))
                : (remainderHint(q, evidence) ??
                    '核对同一人、同一事项的原话，按先后更新。缺少依据就答不知道。');
            return checked(q, rows, evidence, anchors, intent);
        }
    }
    if (ordinary && !recurring) {
        const group = ledger(q, rows, clues);
        if (group !== undefined)
            return group;
    }
    if (recurring && !measure && !compound(q)) {
        const group = repeated();
        if (group !== undefined)
            return group;
    }
    if (ordinary)
        return;
    const pool = rows.filter(eligible);
    // Two literal time hits often leave the unnamed adjustment outside
    // the topic. Keep the wider character search in that case.
    const nearby = config.passageCandidates !== 0 && (!temporal || seed.length >= 3) && neighbourhood(topic, pool);
    const { candidates, overlap, question } = connectedOptions(q, nearby || pool);
    if (candidates.length < 3)
        return;
    const byKey = new Map(candidates.map((d) => [d.row.key, d]));
    const result = [];
    await rankStates({
        states: candidates.map((d) => d.row),
        text: q,
        config,
        isCurrent,
        signal,
        connect(ranked, similarity) {
            const first = ranked[0];
            if (ranked.length < 3)
                return;
            if (first.score < 0.6 || first.score === ranked[1].score)
                return;
            if (compound(q) && /谁/u.test(q) && ranked.length >= 4) {
                const top = ranked
                    .slice(0, 4)
                    .map((r) => byKey.get(r.key).row)
                    .sort((a, b) => a.at - b.at);
                if (seed.includes(top[0]) && seed.includes(top[3]) && parallelPath(q, top, rows)) {
                    result.push(...top);
                    return;
                }
            }
            const path = [first.key];
            // Walk at most three edges, combining relevance to the original question
            // with the strongest connection to an already selected premise.
            while (path.length < (transfer ? 3 : 4)) {
                const [best, other] = ranked
                    .filter((r) => !path.includes(r.key))
                    .map(({ key, score }) => {
                    const { words } = byKey.get(key);
                    // Emphasize the best bridge. Retain question similarity and a second
                    // supporting edge so a chain cannot drift on a single common word.
                    const [edge, second = edge] = path
                        .map((p) => similarity(p, key) + 0.075 * overlap(byKey.get(p).words, words))
                        .sort((a, b) => b - a);
                    return {
                        key,
                        strength: 0.2 * (score + 0.04 * overlap(question, words)) + 0.6 * edge + 0.2 * second,
                        edge,
                    };
                })
                    .sort((a, b) => b.strength - a.strength);
                if (!best || best.strength < 0.65 || best.edge < 0.6)
                    break;
                if (other && best.strength - other.strength < 0.002 && path.length === 3)
                    return;
                // A fourth similar shift can belong to another schedule.
                if (temporal &&
                    path.length === 3 &&
                    !relatedUpdate(byKey.get(best.key).row.value, [
                        topic,
                        ...path.map((p) => byKey.get(p).row.value),
                    ]))
                    break;
                path.push(best.key);
            }
            if (path.length >= 3)
                result.push(...path.map((k) => byKey.get(k).row));
        },
    });
    signal?.throwIfAborted();
    if (!result.some((r) => seed.includes(r)))
        return;
    const evidence = result.sort((a, b) => a.at - b.at);
    const lines = evidence.map((r) => r.value);
    if (transfer) {
        const leg = /^从(\p{Script=Han}{2,8})下车.*(?:走到|步行到)(\p{Script=Han}{2,10})[,，].*分钟/u.exec(lines[1]);
        const next = leg?.[2].replace(/(?:检票口|站台)$/u, '');
        if (!leg ||
            !next ||
            next.length < 2 ||
            !q.includes(leg[2]) ||
            !lines[0].includes(leg[1]) ||
            !/到站|抵达/u.test(lines[0]) ||
            !/换乘|转乘/u.test(lines[2]) ||
            !/发车/u.test(lines[2]) ||
            !lines[2].includes(next) ||
            rows.some((r) => !evidence.includes(r) && (r.value.includes(leg[1]) || r.value.includes(next))))
            return;
    }
    if (!transfer &&
        !compound(q) &&
        !lines.some((s) => /原定|原先|早了|晚了|原计划|提前|推[迟后]|延[后期长]|顺延|缩短|改[为到成]|往[前后]|挪|调整|变[为更]|(?:休息|中断|暂停)了?[零一二两三四五六七八九十百半\d]+(?:个?小时|分钟)/u.test(s)))
        return;
    const anchors = clues
        .filter((w) => lines.some((s) => s.includes(w)) &&
        !rows.some((r) => !evidence.includes(r) && r.value.includes(w)))
        .slice(0, 2);
    if (!anchors.length ||
        new Set(lines).size !== lines.length ||
        new Set(evidence.map((r) => r.at)).size !== lines.length ||
        (!sameEvent([q, ...lines]) && !weeklySetting(q, lines, anchors)))
        return;
    const intent = transfer
        ? '先算到站时刻加步行用时，再算检票或发车截止时刻。只答两者相差的分钟数，信息不足就说不知道。'
        : temporal
            ? timeIntent(q, lines)
            : '只用同一事项的原话。按时间逐项更新，未改的沿用，核对后只答结论。依据不足就说不知道。';
    return checked(q, rows, evidence, anchors, intent);
}
function checked(q, rows, evidence, anchors, intent) {
    const includeSince = evidence[0].at;
    // A rival name for the same role can sit outside the chosen path.
    // Veto the whole answer before another route can reuse a partial path.
    if (/叫什么|名字/u.test(q) && !/分别|各自/u.test(q)) {
        const name = /(\p{Script=Han}{2})(?:叫|名为)(\p{Script=Han}{2,4})[。.！!]?$/u;
        for (const { value } of evidence) {
            const label = name.exec(value);
            if (label &&
                rows.some((r) => {
                    const other = name.exec(r.value);
                    return other && other[1] === label[1] && other[2] !== label[2];
                }))
                return null;
        }
    }
    if (rows.some((r) => r.at >= includeSince &&
        !evidence.includes(r) &&
        /^(?:刚才|那条|之前|上面|其实|再|后来)?(?:[这那]条|上一?条)?(?:更正|取消|撤回|作废|记错|不算|说错|改为|改成)/u.test(r.value) &&
        !separateChange(r, rows, [q, ...evidence.map((e) => e.value)])))
        return null;
    return { evidence, anchors, includeSince, intent };
}
