export function rankChinesePassages(dense, sources, maxSparse) {
    if (dense.length < 2 || !maxSparse)
        return;
    // Short conversation turns have different evidence budgets and frequently
    // rely on paraphrase. Preserve their existing ranking.
    const long = (r) => (sources.get(r.key)?.value.length ?? 0) >= 96;
    if (!long(dense[0]))
        return;
    let first = dense[0];
    const relevance = (r) => r.denseScore + 0.15 * (r.sparseScore / maxSparse);
    for (const r of dense) {
        if (relevance(r) > relevance(first))
            first = r;
    }
    if (!long(first) || first.anchors < 2)
        return;
    // Use the other slot for the strongest remaining semantic match. Two
    // independently supported sources are more useful than repeating one cue.
    return [first, ...dense.filter((r) => r.key !== first.key)];
}
