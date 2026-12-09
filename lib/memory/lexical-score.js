import { contentWords, offScene } from '../language/chinese.js';
import { aliasGroups, normal } from './extraction.js';
const stopWords = new Set('a an am and are as at be can do does for from i in is it me my of on or please the to was what whats which will would you your'.split(' '));
export function terms(text) {
    const out = new Set();
    for (const [word] of normal(text).matchAll(/\p{Script=Han}+|[\p{Script=Latin}0-9]+/gu)) {
        if (/\p{Script=Han}/u.test(word)) {
            const chars = [...word];
            for (let i = 1; i < chars.length; i++)
                out.add(chars[i - 1] + chars[i]);
        }
        else if (!stopWords.has(word))
            out.add(word);
    }
    return out;
}
export function overlap(query, label, original) {
    if (!label)
        return 0;
    const haystack = normal(original);
    const needle = normal(label);
    const target = terms(needle);
    if (!target.size)
        return 0;
    // Do not match "name" inside "filename" or a lone common English word.
    if (needle.length >= 2 && haystack.includes(needle) && /\p{Script=Han}/u.test(needle))
        return 1;
    let hits = 0;
    for (const t of target)
        if (query.has(t))
            hits++;
    return hits / target.size;
}
export function relevance(rows, text, query) {
    const { key } = rows[0];
    const aliases = Object.hasOwn(aliasGroups, key) ? aliasGroups[key] : [];
    const labels = rows[0].kind === 'episode' ? [] : [key, ...aliases, ...rows.map((r) => r.cue)];
    let score = Math.max(0, ...labels.map((label) => overlap(query, label, text)));
    // Matching a promised action in isolation is insufficient to establish the
    // trigger. Use quote overlap only for nonconditional state.
    if (rows.every((r) => r.kind !== 'commitment')) {
        for (const r of rows) {
            const source = terms(r.quote);
            const hits = [...query].filter((t) => source.has(t)).length;
            if (hits >= 2)
                score = Math.max(score, (0.85 * hits) / query.size);
        }
    }
    if (rows[0].kind !== 'commitment') {
        const focus = new Set(contentWords(text));
        if (focus.size >= 2) {
            for (const r of rows) {
                const words = new Set(contentWords(r.quote));
                const matched = [...focus].filter((w) => words.has(w)).length;
                if (matched >= 2)
                    score = Math.max(score, (0.9 * matched) / focus.size);
            }
        }
    }
    return score;
}
export function reportsOrNegatesCue(text, rows) {
    // Literal overlap is weak evidence for intent in reported speech, a
    // hypothetical or a negated cue. Leave semantic cases to the selector.
    const utterance = normal(text).replace(/[.!?。！？]+$/u, '');
    if (rows.every((r) => normal(r.cue) === utterance))
        return false;
    return (offScene(text) ||
        /\b(?:if|suppose|supposing|pretend|not|never|didn't|don't|isn't|won't)\b|\b(?:said|says|asked|asks)\b|如果|假如|假设|并没|没有|别说|没说|不是|(?:他|她|他们|她们|同事|朋友)说/iu.test(text));
}
