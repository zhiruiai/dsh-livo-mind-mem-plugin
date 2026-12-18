const adjacentWindow = 20 * 60 * 1000;
const comparison = /\b(?:total|how many|how much|different|order of|since|between|before|after|first|last|currently|now|compare[ds]?|both|each)\b/iu;
const genericTerms = new Set('many much total different order since between before after first last currently now both each number time ago past hour day days week month year'.split(' '));
// Fuse two independent signals for English episodic evidence. The caller
// supplies only currently visible, attributable original utterances.
const stop = new Set(('a an the and or but as at by for from in into of on to with ' +
    'am are be been did do does had has have is was were will would could should ' +
    'i me my mine we our us you your he her him his she their them they it its this that these those ' +
    'what which who whom whose why when where how about some any please tell give know mentioned').split(' '));
export function englishTerms(text) {
    const words = text
        .normalize('NFKC')
        .toLowerCase()
        .replace(/['’]s\b/gu, '')
        .match(/[\p{L}\d]+/gu) ?? [];
    return words
        .filter((w) => !stop.has(w) && w.length > 1)
        .map((w) => {
        if (w.length > 4 && w.endsWith('ies'))
            return w.slice(0, -3) + 'y';
        if (w.length > 4 && w.endsWith('s') && !/(?:ss|us|is)$/u.test(w))
            return w.slice(0, -1);
        return w;
    });
}
// Documents scored are ephemeral projections, never an alternate memory store.
// BM25 prevents an often-repeated term from dominating short query terms and IDs.
export function rankEnglishSources(rows, text, dense, floor) {
    const query = new Set(englishTerms(text));
    const df = new Map();
    const docs = rows.map((row) => {
        const words = englishTerms(row.value), counts = new Map();
        for (const word of words)
            if (query.has(word))
                counts.set(word, (counts.get(word) ?? 0) + 1);
        for (const word of counts.keys())
            df.set(word, (df.get(word) ?? 0) + 1);
        return { row, words: words.length, counts };
    });
    const avg = docs.reduce((n, d) => n + d.words, 0) / (docs.length || 1) || 1;
    const idf = new Map([...df].map(([word, n]) => [word, Math.log1p((docs.length - n + 0.5) / (n + 0.5))]));
    const scores = new Map((dense ?? []).map((r) => [r.key, r.score]));
    const wantsQuestion = /\b(?:ask(?:ed)?|question(?:s)?)\b/iu.test(text);
    const matches = docs.map(({ row, words, counts }, index) => {
        const norm = 1.2 * (0.25 + (0.75 * words) / avg);
        let sparse = 0;
        for (const [word, n] of counts)
            sparse += ((idf.get(word) ?? 0) * n * 2.2) / (n + norm);
        // Adjacent statements sometimes supply the subject of a pronoun. Treat a
        // temporally adjacent topical match as corroboration, never as a citation.
        let adjacent = 0;
        for (const neighbor of [rows[index - 1], rows[index + 1]]) {
            if (neighbor && Math.abs(neighbor.at - row.at) < adjacentWindow)
                adjacent = Math.max(adjacent, scores.get(neighbor.key) ?? 0);
        }
        const personal = /\b(?:i|we)\s+(?:[a-z]+ed|have|am|got|was|had|went|like|love|enjoy|bought|felt|saw|took|go|can|will)\b|\b(?:my|our)\s+\w+/iu.test(row.value);
        const addressed = /\b(?:you|your)\b/iu.test(row.value);
        const asks = /\?\s*$/u.test(row.value);
        const assertion = wantsQuestion
            ? 0
            : 0.04 * Number(personal) - 0.02 * Number(addressed) - 0.04 * Number(asks);
        return {
            key: row.key,
            at: row.at,
            score: 0,
            support: 0,
            sparse,
            denseScore: scores.get(row.key),
            matchedTerms: [...counts.keys()],
            adjacent,
            assertion,
        };
    });
    const best = Math.max(0, ...matches.map((r) => r.sparse));
    const maxDense = dense?.[0]?.score ?? 0;
    for (const r of matches) {
        // Relative score fusion keeps cosine magnitude differences, unlike voting
        // over ranks, where two near-ties and two vastly different hits look alike.
        const lexical = best ? r.sparse / best : 0;
        const context = 0.15 * Math.max(0, Math.min(r.adjacent, r.denseScore ?? 0) - floor);
        r.support = (r.denseScore ?? 0) + 0.22 * lexical + r.assertion;
        r.score = r.support + context;
    }
    const ranked = matches
        .filter((r) => (r.denseScore !== undefined && r.denseScore >= floor) ||
        (r.matchedTerms.length >= 2 &&
            r.sparse >= best * 0.65 &&
            (r.denseScore === undefined ||
                (r.denseScore >= floor - 0.1 && r.denseScore >= maxDense - 0.24))))
        .sort((a, b) => b.score - a.score);
    // Two nearby turns often describe one occasion. For comparisons and
    // totals, prefer another occasion with comparable direct support, without
    // counting the bonus from proximity to the winner. A time or quantity
    // alone cannot establish that the other occasion is on topic.
    const [first, second] = ranked;
    if (second?.denseScore !== undefined &&
        Math.abs(second.at - first.at) < adjacentWindow &&
        comparison.test(text)) {
        const alternate = ranked.findIndex((r) => Math.abs(r.at - first.at) >= adjacentWindow &&
            r.support >= second.support - 0.1 &&
            r.matchedTerms.some((term) => !genericTerms.has(term) && !/^\d+$/u.test(term)));
        if (alternate > 1)
            ranked.splice(1, 0, ...ranked.splice(alternate, 1));
    }
    return ranked;
}
