import { sharedClues } from './evidence-pair.js';
// Overlapping fragments of the same noun count as a single clue.
export function independentClues(links, a, b) {
    return links.some((x) => links.some((y) => [a, b].every((s) => s.indexOf(x) + x.length <= s.indexOf(y) || s.indexOf(y) + y.length <= s.indexOf(x))));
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
