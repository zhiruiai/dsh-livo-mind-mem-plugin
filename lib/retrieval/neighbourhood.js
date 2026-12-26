import { sharedClues } from './evidence-pair.js';
// Nomination only. The caller still checks revisions, visibility and
// evidence against the whole read. Never trim a large or ambiguous frontier.
export function neighbourhood(q, rows) {
    if (rows.length <= 63 || q.length > 100 || rows.some((r) => r.dialogue || r.value.length > 160))
        return;
    const terms = sharedClues(q, '').filter((w) => !/[谁哪怎几多少什么]|最终|每次|分别|原定/u.test(w) && rows.some((r) => r.value.includes(w)));
    if (terms.length < 2)
        return;
    let frontier = rows.filter((r) => terms.some((w) => r.value.includes(w)));
    if (frontier.length < 2 || frontier.length > 4 || frontier.some((r) => r.value.includes('《')))
        return;
    const pool = new Set(frontier);
    // A role or name in one source may be the only link to the next one.
    for (let hop = 0; hop < 2 && frontier.length; hop++) {
        const links = [...new Set(frontier.flatMap((r) => sharedClues(r.value, q)))];
        if (links.length > 192)
            return;
        frontier = rows.filter((r) => !pool.has(r) && links.some((w) => r.value.includes(w)));
        if (pool.size + frontier.length > 24)
            return;
        for (const r of frontier)
            pool.add(r);
    }
    if (pool.size >= 3)
        return rows.filter((r) => pool.has(r));
}
