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
// A standalone identifier binding (e.g. 我的设备编号是BX47。) has no
// numerical operand. Never excuse a substring, a unit, or a shared topic.
export function independentId(source, context) {
    if (typeof source !== 'string' || typeof context !== 'string')
        return false;
    const match = /^我的([\p{Script=Han}a-z]{1,20})\d{0,12}是([\p{Script=Han}a-z]{1,20})\d{0,12}。$/iu.exec(source);
    if (!match || !/[a-z]\d/iu.test(source))
        return false;
    const [, field, label] = match;
    if (!/(?:编号|编码|型号)$/u.test(field) && !/[a-z]\d+是/iu.test(source))
        return false;
    if (/取消|更正|提前|推迟|作废|时间|金额|数量|余额|[改撤错不没补退另换零一两二三四五六七八九十百千万]/u.test(source))
        return false;
    for (const part of [field, label]) {
        if (context.includes(normal(part)))
            return false;
        for (const word of terms(part))
            if (context.includes(word))
                return false;
    }
    return true;
}
export const fieldNames = (key) => Object.hasOwn(aliasGroups, key) ? [key, ...aliasGroups[key]] : [key];
function hits(a, b) {
    let count = 0;
    for (const word of a)
        if (b.has(word))
            count++;
    return count;
}
// Compile each field once when checking it against several earlier episodes.
function labelScore(label) {
    const needle = normal(label), target = terms(needle);
    const literal = needle.length >= 2 && /\p{Script=Han}/u.test(needle);
    return (query, text) => {
        if (!target.size)
            return 0;
        if (literal && text.includes(needle))
            return 1;
        return hits(target, query) / target.size;
    };
}
export function episodeVisibility(versions) {
    const labels = new Map();
    return (r) => {
        const words = terms(r.value), text = normal(r.value);
        return !versions.some((v) => {
            if (v.effective < r.effective)
                return false;
            let field = labels.get(v.key);
            if (!field) {
                field = fieldNames(v.key).map(labelScore);
                labels.set(v.key, field);
            }
            return field.some((score) => score(words, text) === 1);
        });
    };
}
// Share only features of visible source text. Queries are always tokenized
// separately, and the whole index expires with its owning state view.
export function viewLexicon() {
    let remaining = 512 * 1024;
    function cached(compile) {
        const entries = new Map();
        return (text) => {
            const found = entries.get(text);
            if (found !== undefined)
                return found;
            const value = compile(text);
            if (text.length < remaining) {
                remaining -= text.length + 1;
                entries.set(text, value);
            }
            return value;
        };
    }
    return { label: cached(labelScore), quote: cached(terms) };
}
export function relevance(text, { label, quote } = { label: labelScore, quote: terms }) {
    const query = terms(text), normalized = normal(text), focus = new Set(contentWords(text));
    return (rows) => {
        const { key, kind } = rows[0];
        let score = 0;
        if (kind !== 'episode') {
            const fields = fieldNames(key);
            for (const { cue } of rows)
                if (cue && cue !== key)
                    fields.push(cue);
            for (const field of fields) {
                score = Math.max(score, label(field)(query, normalized));
                if (score === 1)
                    return 1;
            }
        }
        // A promised action alone cannot establish its trigger.
        if (query.size >= 2 && score <= 0.85 && rows.every((r) => r.kind !== 'commitment')) {
            for (const r of rows) {
                const count = hits(query, quote(r.quote));
                if (count >= 2)
                    score = Math.max(score, (0.85 * count) / query.size);
            }
        }
        if (kind !== 'commitment' && focus.size >= 2 && score <= 0.9) {
            for (const r of rows) {
                // Substrings can disprove a two-word match, never establish one.
                // For long prompts go straight to segmentation rather than scanning per word.
                if (focus.size <= 12) {
                    const quote = r.quote.normalize('NFKC').toLowerCase();
                    let possible = 0;
                    for (const word of focus)
                        if (quote.includes(word) && ++possible === 2)
                            break;
                    if (possible < 2)
                        continue;
                }
                const count = hits(focus, new Set(contentWords(r.quote)));
                if (count >= 2)
                    score = Math.max(score, (0.9 * count) / focus.size);
            }
        }
        return score;
    };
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
