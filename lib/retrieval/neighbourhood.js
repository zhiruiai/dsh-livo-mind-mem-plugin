import { eventDay, normalizeWeekdays } from '../language/event-day.js';
import { reasoningTask } from '../language/chinese.js';
import { coherentGroup, sameEvent, sharedClues, statement } from './evidence-pair.js';
// Overlapping fragments of the same noun count as a single clue.
export function independentClues(links, a, b) {
    return links.some((x) => links.some((y) => [a, b].every((s) => s.indexOf(x) + x.length <= s.indexOf(y) || s.indexOf(y) + y.length <= s.indexOf(x))));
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
    const different = (s) => /上回|上次|去年|另外?一[家组只批单次]|上周末|试跑|返程时/u.test(s);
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
    return rows.filter(({ value: s }) => !different(s) &&
        !elsewhere(s) &&
        !(count &&
            (room(s) ||
                (!temporal && shift(s)) ||
                (/^(?:隔壁|同事|邻居)/u.test(s) && !/隔壁|同事|邻居/u.test(q)))));
}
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
    const day = count && q.match(eventDay)?.[0];
    const labels = [...clues, ...(day ? [day] : [])].filter((w) => uses(w).length && uses(w).length <= 5);
    if (labels.length < 2)
        return;
    const hits = (r) => labels.filter((w) => r.value.includes(w));
    const seeds = scope.filter((r) => hits(r).length >= 2 || (day && uses(day).length === 2 && r.value.includes(day)));
    if (!seeds.length || seeds.length > 6)
        return;
    const first = seeds.sort((a, b) => hits(b).length - hits(a).length || a.at - b.at)[0];
    const group = new Set([first]);
    // A shared venue alone cannot put two measured items on one bill.
    const units = (s) => [
        ...s.matchAll(/[每0-9零一二三四五六七八九十百千万半两](公里|公斤|千克|毫升|厘米|[克升米张枚瓶件本袋套只份捆罐盆杯箱盒包斤])/gu),
    ].map((m) => m[1]
        .replace(/公斤|斤|千克/u, '克')
        .replace(/毫升/u, '升')
        .replace(/公里|厘米/u, '米'));
    const sameUnit = (a, b) => units(a).some((u) => units(b).includes(u));
    const words = (s) => sharedClues(s, '').filter((w) => !/^每|叫|分别|日期|[用每]$|以前|目前|全部|今年|当天|随后|上周|周末/u.test(w));
    for (const row of group) {
        if (row.dialogue || row.value.length > 140)
            return;
        const peers = new Map();
        for (const w of words(row.value)) {
            const matches = uses(w);
            if (matches.length > 4)
                continue;
            for (const other of matches)
                if (!group.has(other))
                    peers.set(other, [...(peers.get(other) ?? []), w]);
        }
        for (const [other, links] of peers) {
            const w = links[0];
            if (links.length > 1 ||
                (count &&
                    (labels.includes(w) || uses(w).length === 2) &&
                    sameUnit(row.value, other.value)) ||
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
    const links = [...index.keys()].filter((w) => uses(w).length >= 2 && closed(w));
    const context = labels.filter((w) => lines.every((s) => s.includes(w)));
    if (!independentClues(anchors, q, text) ||
        !links.length ||
        !independentClues([...links, ...context], text, text) ||
        new Set(lines).size !== group.size ||
        new Set(evidence.map((r) => r.at)).size !== group.size)
        return;
    const changed = handoff && lines.some((s) => /换成|改由/u.test(s));
    // A multi-party transition needs a specific name at each step. A shared
    // verb or role by itself may skip an intervening swap of assignments.
    if (handoff &&
        !changed &&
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
    const compare = (s) => recurring
        ? normalizeWeekdays(s).replace(eventDay, ' ')
        : changed
            ? s.replace(/改由|换成/gu, '交由')
            : s;
    if (!coherentGroup(compare(q), lines.map(compare)))
        return;
    const second = anchors.find((w) => independentClues([anchors[0], w], q, text));
    return { evidence, anchors: second ? [anchors[0], second] : anchors.slice(0, 2) };
}
