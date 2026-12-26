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
