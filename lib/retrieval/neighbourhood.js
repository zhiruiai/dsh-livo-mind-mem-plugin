import { eventDay, normalizeWeekdays } from '../language/event-day.js';
import { reasoningTask } from '../language/chinese.js';
import { coherentGroup, connectedChain, corrected, otherOwner, sameEvent, sharedClues, statement, } from './evidence-pair.js';
import { independentClues, instant, interval, measures, measuredSpan, relay, } from './evidence-span.js';
export { independentClues } from './evidence-span.js';
// A title can change along a path (collection → chapter → author). Only
// follow an explicit pair of titles with exactly one source on either side.
export function titlePath(q, clues, rows) {
    const action = q.match(/我[选挑用看听读念讲放播唱练]/u)?.[0];
    if (q.includes('《') ||
        (!action && rows.length <= 63) ||
        !rows.some((r) => r.value.includes('《')))
        return;
    const follow = (row, title) => {
        const other = rows.filter((r) => r !== row && r.value.includes(title));
        if (other.length === 1 && other[0].at > row.at)
            return other[0];
    };
    const matching = rows.filter(({ value }) => independentClues(clues.filter((w) => value.includes(w)), q, value));
    // Sometimes the first source names the work itself. Each subsequent
    // source must independently account for another part of the question.
    if (matching.length === 1 && rows.length > 63) {
        const [start] = matching;
        const end = /(?:叫|名为|是)(《[^《》]{2,18}》)[。.！!]?$/u;
        const title = end.exec(start.value)?.[1];
        if (title && start.value.indexOf('《') === start.value.lastIndexOf('《')) {
            const bridge = follow(start, title);
            if (!bridge?.value.startsWith(title))
                return;
            const relation = bridge.value.slice(title.length);
            const part = end.exec(relation);
            if (!part || part[0].startsWith('是') || relation.slice(0, part.index).includes('《'))
                return;
            const last = follow(bridge, part[1]);
            if (!last || last.value.replace(part[1], '').includes('《'))
                return;
            const adds = (s, previous) => clues.some((w) => s.includes(w) && !previous.includes(w));
            if (!adds(relation.slice(0, part.index), start.value) ||
                !adds(last.value.replace(part[1], ''), start.value + bridge.value))
                return;
            return checkedTitles(q, rows, [start, bridge, last], [title, part[1]]);
        }
    }
    if (!action)
        return;
    const starts = matching.filter((r) => r.value.includes('我'));
    if (starts.length !== 1 || !starts[0].value.includes(action))
        return;
    const [first] = starts;
    const links = sharedClues(first.value, q);
    const next = rows.filter((r) => r !== first &&
        r.value.includes('《') &&
        independentClues(links.filter((w) => r.value.includes(w)), first.value, r.value));
    if (next.length !== 1 || next[0].at <= first.at)
        return;
    const named = /^(\p{Script=Han}+?)(?:叫|名为|是)(《[^《》]{2,18}》)[。.！!]?$/u;
    const work = named.exec(next[0].value);
    if (!work)
        return;
    const bridge = follow(next[0], work[2]);
    if (!bridge?.value.startsWith(work[2]))
        return;
    const part = named.exec(bridge.value.slice(work[2].length));
    if (!part || !/^的?(?:第[一二三四五六七八九十\d]+[篇章节回集首段]|开场曲|首曲)$/u.test(part[1]))
        return;
    // The selected item must be this exact part of this work. Two shared
    // words alone cannot distinguish a different gift or a different chapter.
    const item = (s) => s
        .replace(/[。.！!]$/u, '')
        .replace(/(?:开场曲|首曲)$/u, '第一首')
        .replace(/[这那]一?[本张册部]|里(?=的?第)|的/gu, '');
    const choice = first.value.slice(first.value.indexOf(action) + action.length);
    if (item(choice.replace(/^(?:了|的是|是)/u, '')) !== item(work[1] + part[1]))
        return;
    const last = follow(bridge, part[2]);
    if (!last?.value.startsWith(part[2]))
        return;
    const detail = last.value.slice(part[2].length);
    const evidence = [first, next[0], bridge, last];
    if (/[《》，,；;]|[。.!！]./u.test(detail) ||
        !clues.some((w) => detail.includes(w) && !first.value.includes(w)))
        return;
    return checkedTitles(q, rows, evidence, [work[2], part[2]], part[1].replace(/^的/u, ''));
}
function checkedTitles(q, rows, evidence, anchors, part) {
    if (evidence.some((r) => otherOwner(q, r.value) || /上次|上回|去年|另[一外]/u.test(r.value)) ||
        !coherentGroup(q, evidence.map((r) => r.value.replace(/[《》]/gu, ''))))
        return;
    const terms = evidence.flatMap((r) => sharedClues(r.value, ''));
    if (part)
        terms.push(part);
    const implicit = /^(?:刚才|后来|之前)?(?:上一?条|[这那]条|我)?(?:改成|换成|撤回|作废|更正)/u;
    if (rows.some(({ at, value }) => at >= evidence[0].at &&
        corrected(value) &&
        (implicit.test(value) || terms.some((w) => value.includes(w)))))
        return null;
    return { evidence, anchors };
}
function splitStart(q, clues, rows) {
    // Two distinct clues from the question may point at separate sources.
    // Accept only one possible pair, with a private link unique to the pair.
    const labels = [...clues, ...(q.match(/(?:老|第)[一二三四五六七八九十]+/gu) ?? [])];
    const hits = rows.filter((r) => labels.some((w) => r.value.includes(w)));
    if (hits.length < 2 || hits.length > 6 || hits.some((r) => r.dialogue || r.value.length > 140))
        return;
    let pair;
    for (const [i, a] of hits.entries())
        for (const b of hits.slice(i + 1)) {
            const left = labels.find((w) => a.value.includes(w) && !b.value.includes(w));
            const right = labels.find((w) => b.value.includes(w) && !a.value.includes(w));
            if (!left || !right || !independentClues([left, right], q, a.value + ' ' + b.value))
                continue;
            const link = sharedClues(a.value, q).find((w) => b.value.includes(w) && !rows.some((r) => r !== a && r !== b && r.value.includes(w)));
            if (!link)
                continue;
            if (pair)
                return;
            pair = { rows: [a, b], clues: [left, right] };
        }
    return pair;
}
// Pairs of labels can persist through a reassignment even when the subject
// changes at every step. Require a single closed component, not the best path.
export function pairedAssignments(q, clues, rows, nominate = false) {
    // A single question can span several parallel assignments. A three-
    // character name is also useful as a seed, never as proof of an edge.
    const starts = rows.filter(({ value }) => independentClues(clues.filter((w) => value.includes(w)), q, value));
    if (!nominate && !starts.length) {
        const names = clues
            .map((w) => q.slice(q.indexOf(w), q.indexOf(w) + 3))
            .filter((w) => w.length === 3 && clues.includes(w.slice(1)));
        if (names.length)
            starts.push(...rows.filter((r) => names.some((w) => r.value.includes(w))));
    }
    if (starts.length > 4 || (nominate && !starts.length))
        return;
    const seed = starts.length
        ? { rows: [starts.sort((a, b) => a.at - b.at)[0]], clues }
        : splitStart(q, clues, rows);
    if (!seed)
        return;
    const group = new Set(seed.rows);
    const edges = [];
    for (const row of group) {
        const a = row.value;
        if (a.length > 140 || row.dialogue)
            return;
        const words = [
            ...sharedClues(a, ''),
            ...(a.match(/(?:第[一二三四五六七八九十]名|[一二三四五六七八九十]号\p{Script=Han})/gu) ?? []),
        ];
        for (const next of rows) {
            if (group.has(next))
                continue;
            const b = next.value;
            const links = words.filter((w) => b.includes(w));
            if (!independentClues(links, a, b))
                continue;
            edges.push([a, b, links]);
            group.add(next);
            if (group.size > 4)
                return;
        }
    }
    if (group.size !== (nominate || !starts.length ? 3 : 4) || !starts.every((r) => group.has(r)))
        return;
    const evidence = [...group].sort((a, b) => a.at - b.at);
    const lines = evidence.map((r) => r.value);
    const outside = rows.filter((r) => !group.has(r));
    const unique = (w) => !outside.some((r) => r.value.includes(w));
    const anchors = seed.clues.filter((w) => lines.some((s) => s.includes(w)) && unique(w));
    if (!anchors.length ||
        (!starts.length && anchors.length !== 2) ||
        !(nominate ? lines.every(statement) && sameEvent([q, ...lines]) : coherentGroup(q, lines)) ||
        new Set(lines).size !== group.size ||
        new Set(evidence.map((r) => r.at)).size !== group.size ||
        !edges.every(([a, b, links]) => independentClues(links.filter(unique), a, b)))
        return;
    return { evidence, anchors: anchors.slice(0, 2) };
}
// Nomination only. The caller still checks revisions, visibility and
// evidence against the whole read. Never trim a large or ambiguous frontier.
export function neighbourhood(q, rows) {
    if (rows.length <= 63 || q.length > 100 || rows.some((r) => r.dialogue || r.value.length > 160))
        return;
    const clues = sharedClues(q, '').filter((w) => !/[谁哪怎几多少什么]|最终|每次|分别|原定/u.test(w) && rows.some((r) => r.value.includes(w)));
    // A locative suffix can link every garden or shop in the archive.
    // Only ignore it if the more specific place is itself a matched clue.
    const terms = clues.filter((w) => !w.endsWith('里') ||
        !clues.some((p) => p.endsWith(w[0]) && q.includes(p + '里')) ||
        rows.filter((r) => r.value.includes(w)).length <= 24);
    if (terms.length < 2)
        return;
    let frontier = rows.filter((r) => terms.some((w) => r.value.includes(w)));
    if (!frontier.length || frontier.length > 4 || frontier.some((r) => r.value.includes('《')))
        return;
    // If every premise directly matches, a fourth incidental hit can bring
    // unrelated branches into the ranking. Keep the linked trio for nomination.
    if (frontier.length === 4 && !reasoningTask(q)) {
        const trio = pairedAssignments(q, terms, rows, true)?.evidence;
        if (trio?.every((r) => frontier.includes(r)))
            return frontier.filter((r) => trio.includes(r));
    }
    const single = frontier.length === 1;
    if (single && !independentClues(terms, q, frontier[0].value))
        return;
    const pool = new Set(frontier);
    // A role or name in one source may be the only link to the next one.
    for (let hop = 0; hop < (single ? 3 : 2) && frontier.length; hop++) {
        const links = [...new Set(frontier.flatMap((r) => sharedClues(r.value, q)))];
        if (links.length > 192)
            return;
        const next = rows.filter((r) => !pool.has(r) && links.some((w) => r.value.includes(w)));
        if (pool.size + next.length > 24)
            return;
        if (single && next.length) {
            if (next.length !== 1 || next[0].value.includes('《'))
                return;
            const shared = links.filter((w) => next[0].value.includes(w));
            if (!independentClues(shared, frontier[0].value, next[0].value))
                return;
        }
        frontier = next;
        for (const r of frontier)
            pool.add(r);
    }
    if (pool.size >= 3)
        return rows.filter((r) => pool.has(r));
}
function topicScope(q, rows, count, temporal) {
    const different = (s) => ((count || temporal) && /上回|去年/u.test(s)) ||
        /上次|另外?一[家组只批单次张]|上周末|试跑|返程时/u.test(s);
    if (different(q))
        return;
    const point = /在(\p{Script=Han}{2})(\p{Script=Han}{3})/u.exec(q);
    const elsewhere = (s) => point &&
        s.includes('在') &&
        s.includes(point[2]) &&
        [...s.matchAll(/在(\p{Script=Han}{2})(\p{Script=Han}{3})/gu)].some(([, place, action]) => action === point[2] && place !== point[1]);
    const conflicts = (label) => {
        const match = label.exec(q)?.[0];
        return (s) => match && label.test(s) && !s.includes(match);
    };
    const room = conflicts(/客厅|餐厅|厨房|书房|卧室|阳台/u);
    const shift = conflicts(/上午|下午|晚上/u);
    const foreign = (s) => otherOwner(q, s) ||
        (!q.includes('那期') && /^(?:同事|朋友|[哥姐弟妹])[\p{Script=Han}]{0,3}那期/u.test(s));
    return rows.filter(({ value: s }) => !different(s) &&
        !elsewhere(s) &&
        !((count || temporal) && foreign(s)) &&
        !(count &&
            (room(s) ||
                (!temporal && shift(s)) ||
                (/^(?:隔壁|同事|邻居)/u.test(s) && !/隔壁|同事|邻居/u.test(q)))));
}
const ratio = /[0-9一二三四五六七八九十百](?:比|分之)[0-9一二三四五六七八九十百]/u;
// Bounded expansion through literal, uncommon labels. A single bridge is
// sufficient only for repeated measurements or an unambiguous handoff.
export function linkedTopic(q, clues, rows, temporal) {
    const count = reasoningTask(q) === 'quantity' || /几整?天|多少/u.test(q);
    const handoff = !count && !temporal && /谁|什么|哪/u.test(q);
    if (!handoff && !temporal && !count)
        return;
    const scope = topicScope(q, rows, count, temporal);
    if (!scope)
        return;
    const index = new Map();
    const uses = (word) => {
        if (!index.has(word))
            index.set(word, scope.filter((r) => r.value.includes(word)));
        return index.get(word);
    };
    const day = (count || temporal) && q.match(eventDay)?.[0];
    const owners = temporal ? [...new Set(q.match(/我家|我俩|我们/gu))] : [];
    const labels = [...new Set([...clues, ...owners, ...(day ? [day] : [])])].filter((w) => uses(w).length && uses(w).length <= 5);
    if (count || temporal) {
        const span = measuredSpan(q, labels, uses, temporal);
        if (span)
            return span;
    }
    if (handoff || temporal) {
        const path = relay(q, labels, uses, temporal);
        if (path)
            return path;
    }
    if (labels.length < 2)
        return;
    // Probing a different path must not add anchors to the main search.
    const topicWords = new Set(labels);
    const hits = (r) => labels.filter((w) => r.value.includes(w));
    const seeds = scope.filter((r) => hits(r).length >= 2 || (day && uses(day).length === 2 && r.value.includes(day)));
    if (!seeds.length || seeds.length > 6)
        return;
    const first = seeds.sort((a, b) => hits(b).length - hits(a).length || a.at - b.at)[0];
    const group = new Set([first]);
    const units = new Map();
    const dimensions = (s) => {
        if (!units.has(s))
            units.set(s, measures(s));
        return units.get(s);
    };
    const sameUnit = (a, b) => [...dimensions(a)].some((u) => dimensions(b).has(u));
    // A relative time can point backwards to a unique clock or date. A
    // venue also in the question needs independent ownership evidence.
    const timeLink = (word, target) => {
        const matches = uses(word);
        if (!q.includes(word))
            return matches.length === 2 && instant.test(target.value);
        if (interval.test(target.value) && hits(target).length >= 2)
            return true;
        return (instant.test(target.value) &&
            !owners.includes(word) &&
            matches.filter((r) => instant.test(r.value)).length === 1 &&
            owners.some((p) => matches.filter((r) => r.value.includes(p)).length >= 2));
    };
    if (count && day && uses(day).length === 2 && first.value.includes(day)) {
        // Two measurements on a named day can use different units for the
        // same action. Require that action as well as the calendar match.
        for (const r of uses(day))
            if (dimensions(r.value).size &&
                r.value
                    .match(/[^的好去有没在是到说]了/gu)
                    ?.some((w) => q.includes(w) && first.value.includes(w)))
                group.add(r);
    }
    const words = (s) => [...sharedClues(s, ''), ...owners.filter((w) => s.includes(w))].filter((w) => !/^每|叫|分别|日期|[用每]$|以前|目前|全部|今年|当天|随后|上周|周末|上回/u.test(w));
    for (const row of group) {
        if (row.dialogue || row.value.length > 140)
            return;
        const peers = new Map();
        for (const w of words(row.value)) {
            topicWords.add(w);
            const matches = uses(w);
            if (matches.length > 4)
                continue;
            for (const other of matches)
                if (!group.has(other))
                    peers.set(other, [...(peers.get(other) ?? []), w]);
        }
        for (const [other, links] of peers) {
            const w = links[0];
            // Two overlapping fragments of one verb are weak evidence. Don't
            // pull an unmeasured side story into a calculation on that basis.
            if ((count || (temporal && /几点|几月|几号|多久/u.test(q))) &&
                links.length > 1 &&
                hits(other).length < 2 &&
                !dimensions(other.value).size &&
                !instant.test(other.value) &&
                !interval.test(other.value) &&
                !corrected(other.value) &&
                !/[\d零二两三四五六七八九十百千万半]|一[元天次本盒张斤]|改|变|例外|取消|减|加|少|多|剩|退|延|只|不|没|除/u.test(other.value) &&
                !independentClues(links, row.value, other.value))
                continue;
            if ((links.length > 1 &&
                (!temporal ||
                    !owners.length ||
                    !instant.test(other.value) ||
                    independentClues(links, row.value, other.value))) ||
                (count &&
                    (labels.includes(w) || uses(w).length === 2) &&
                    (sameUnit(row.value, other.value) ||
                        (labels.includes(w) &&
                            ratio.test(row.value) &&
                            hits(row).length >= 2 &&
                            seeds.some((r) => r !== other && sameUnit(r.value, other.value))))) ||
                (temporal && interval.test(row.value) && timeLink(w, other)) ||
                (handoff &&
                    hits(row).length >= 2 &&
                    !q.includes(w) &&
                    uses(w).length === 2 &&
                    words(other.value).some((k) => k !== w && !q.includes(k) && uses(k).length === 2)))
                group.add(other);
            if (group.size > 4)
                return;
        }
    }
    if (count && group.size === 2) {
        const tail = seeds.filter((r) => !group.has(r) &&
            independentClues(hits(r).filter((w) => uses(w).length === 1), q, r.value) &&
            [...group].some((p) => sameUnit(p.value, r.value)));
        if (tail.length === 1)
            group.add(tail[0]);
        // A later receipt may abbreviate both the beneficiary and the item.
        // Require two rare shared characters and the rate's output unit.
        const requested = q.replace(/多少|几/gu, '每');
        if (!tail.length &&
            [...group].some((r) => dimensions(r.value).size === 2 && sameUnit(r.value, requested))) {
            const chars = [
                ...new Set(q.replace(/[我你他的了在这那有个几多少块张元最后还剩一共总计]/gu, '')),
            ].filter((w) => /\p{Script=Han}/u.test(w) && first.value.includes(w) && uses(w).length <= 4);
            const more = [...new Set(chars.flatMap(uses))].filter((r) => !group.has(r) &&
                sameUnit(r.value, requested) &&
                chars.some((c) => r.value.includes(c) &&
                    chars.some((d) => r.value.includes(d) && Math.abs(q.indexOf(c) - q.indexOf(d)) > 1)));
            if (more.length === 1) {
                group.add(more[0]);
                labels.push(...chars.filter((w) => more[0].value.includes(w)));
            }
        }
    }
    if (group.size < 3)
        return;
    if (count && clues.some((w) => /^[邮运餐车]费$/u.test(w) && uses(w).length > 1))
        return;
    const closed = (w) => uses(w).every((r) => group.has(r));
    // A fourth receipt sharing only the broader context (a person or
    // business) must not override three receipts naming the requested item.
    if (group.size === 4 && count) {
        const focus = labels.filter((w) => !/[年周日天次月时]/u.test(w) && uses(w).length === 3 && closed(w));
        const rival = [...group].find((r) => focus.length && focus.every((w) => !r.value.includes(w)));
        if (rival &&
            hits(rival).length &&
            hits(rival).every((w) => uses(w).length === 4) &&
            !words(rival.value).some((w) => !q.includes(w) && uses(w).length === 2 && closed(w)))
            group.delete(rival);
    }
    const evidence = [...group].sort((a, b) => a.at - b.at);
    const lines = evidence.map((r) => r.value), text = lines.join(' ');
    const anchors = labels.filter(closed);
    const links = [...topicWords].filter((w) => uses(w).length >= 2 && closed(w));
    const context = labels.filter((w) => lines.every((s) => s.includes(w)));
    // Only a single two-unit receipt can bridge disjoint endpoints.
    const rates = count ? lines.filter((s) => dimensions(s).size === 2) : [];
    const ends = lines.filter((s) => !rates.includes(s));
    const rate = rates.length === 1 &&
        ends.length === 2 &&
        ends.every((t) => sameUnit(rates[0], t)) &&
        !sameUnit(ends[0], ends[1]);
    const timed = temporal &&
        lines.filter((s) => instant.test(s)).length === 1 &&
        ((lines.filter((s) => interval.test(s)).length >= 2 &&
            anchors.filter((w) => uses(w).length === 1).length >= 2) ||
            (context.length >= 2 && /每[0-9一二两三四五六七八九十]*[周天]/u.test(text)));
    const verifiedPath = handoff &&
        lines.length === 3 &&
        connectedChain(q, lines, rows.map((r) => r.value));
    if ((!independentClues(anchors, q, text) &&
        !(verifiedPath && anchors.length >= 2 && links.length >= 3)) ||
        !links.length ||
        (!rate && !timed && !independentClues([...links, ...context], text, text)) ||
        new Set(lines).size !== group.size ||
        new Set(evidence.map((r) => r.at)).size !== group.size)
        return;
    const changed = handoff && lines.some((s) => /换成|改由/u.test(s));
    // A multi-party transition needs a specific name at each step. A shared
    // verb or role by itself may skip an intervening swap of assignments.
    if (handoff &&
        !changed &&
        !verifiedPath &&
        !lines.slice(1).every((s, i) => links.some((w) => {
            const name = s.slice(s.indexOf(w), s.indexOf(w) + 3);
            return (s.includes(w) &&
                name.length === 3 &&
                !q.includes(name) &&
                uses(w).length === 2 &&
                lines[i].includes(name));
        })))
        return;
    // The first date and a stated exception may differ within a recurrence.
    // Retain the original dates and all replacement wording in the quotes.
    const recurring = temporal &&
        !normalizeWeekdays(q).match(eventDay) &&
        lines.some((s) => /相差|每隔|间隔|连续|每周|每[一二三四五六七八九十]+天/u.test(s)) &&
        anchors.some((w) => lines.every((s) => s.includes(w)));
    // A proposed dimension is an operand, not a correction to the original
    // measurement. Only mask that marker for a single, jointly named target.
    const target = /(?:准备|打算)把[^，。]{1,12}改到(?=\p{Script=Han}{0,4}[一二三四五六七八九十百半\d]+(?:毫米|厘米|米))/u;
    const sizing = count &&
        /多少(?:毫米|厘米|米)/u.test(q) &&
        independentClues(context, q, text) &&
        lines.every((s) => dimensions(s).has('米')) &&
        lines.filter((s) => target.test(s)).length === 1;
    const compare = (s) => sizing
        ? s.replace(target, (part) => part.slice(0, -2) + '做到')
        : recurring
            ? normalizeWeekdays(s).replace(eventDay, ' ')
            : changed
                ? s.replace(/改由|换成/gu, '交由')
                : s;
    if (!coherentGroup(compare(q), lines.map(compare)))
        return;
    const second = anchors.find((w) => independentClues([anchors[0], w], q, text));
    return { evidence, anchors: second ? [anchors[0], second] : anchors.slice(0, 2) };
}
