// Rerank only candidates admitted by the caller. The server may return
// scores and indices; its text is never accepted as memory.
export async function rerankPassages({ query, rows, config, signal, }) {
    signal?.throwIfAborted();
    if (typeof query !== 'string' ||
        !query.trim() ||
        !config?.url ||
        !config.model ||
        !Array.isArray(rows) ||
        !rows.length ||
        rows.length > 12)
        return null;
    try {
        const url = new URL(config.url);
        if (!['http:', 'https:'].includes(url.protocol) ||
            url.username ||
            url.password ||
            rows.some((r) => !r.key || typeof r.value !== 'string' || !r.value.trim()))
            return null;
        const token = config.apiKeyEnv && process.env[config.apiKeyEnv];
        if (config.apiKeyEnv && !token)
            return null;
        const ms = typeof config.timeoutMs === 'number' && Number.isSafeInteger(config.timeoutMs)
            ? Math.max(1, Math.min(60000, config.timeoutMs))
            : 15000;
        const deadline = AbortSignal.timeout(ms);
        const res = await fetch(url, {
            method: 'POST',
            redirect: 'error',
            signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
            headers: {
                'content-type': 'application/json',
                ...(token && { authorization: 'Bearer ' + token }),
            },
            body: JSON.stringify({
                model: config.model,
                query: query.slice(0, 1600),
                documents: rows.map((r) => r.value.slice(0, 2000)),
                top_n: rows.length,
            }),
        });
        if (!res.ok || !res.body) {
            await res.body?.cancel();
            return null;
        }
        const chunks = [];
        let bytes = 0;
        for await (const chunk of res.body) {
            bytes += chunk.length;
            if (bytes > 64 * 1024)
                return null;
            chunks.push(chunk);
        }
        const { results } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!Array.isArray(results) ||
            results.length !== rows.length ||
            new Set(results.map((r) => r.index)).size !== rows.length ||
            results.some((r) => !Number.isInteger(r.index) || !rows[r.index] || !Number.isFinite(r.relevance_score)))
            return null;
        return results
            .map((r) => ({ key: rows[r.index].key, score: r.relevance_score }))
            .sort((a, b) => b.score - a.score);
    }
    catch {
        signal?.throwIfAborted();
        return null;
    }
}
