import { eventDay } from '../language/event-day.js';
import { coherentGroup, sharedClues } from './evidence-pair.js';
// Overlapping fragments of the same noun count as a single clue.
export function independentClues(links, a, b) {
    return links.some((x) => links.some((y) => [a, b].every((s) => s.indexOf(x) + x.length <= s.indexOf(y) || s.indexOf(y) + y.length <= s.indexOf(x))));
}
// Treat a unit as a dimension, never as the identity of the item.
// A package size or a rate can be the only link between two dimensions.
export function measures(s) {
    const units = new Set();
    for (const [, unit] of s.matchAll(/[每0-9零一二三四五六七八九十百千万半两](公里|公斤|千[克米]|毫升|厘米|[克升米张枚瓶件本袋套只份捆罐盆杯箱盒包斤圈块个])/gu)) {
        units.add(unit
            .replace(/公斤|斤|千克/u, '克')
            .replace(/毫升/u, '升')
            .replace(/公里|厘米|千米/u, '米'));
    }
    return units;
}
export const instant = /[0-9零一二两三四五六七八九十](?:点|月.{1,3}[日号])|\d[:：]\d\d|(?:星期|周)[一二三四五六日天]/u;
export const interval = /分钟|小时|刻钟|次日|当天|那天|[0-9一二两三四五六七八九十]+天[前后]/u;
const period = /[0-9一二两三四五六七八九十](晚|天)(?![上下])/u;
function measuredGap(q, start, end, uses, timed) {
    const base = measures(start.value);
    const unit = timed
        ? period.exec(end.value)?.[1]
        : [...base].find((u) => ['升', '米', '克'].includes(u) && measures(end.value).has(u));
    if (!unit)
        return;
    if (timed) {
        if (!instant.test(start.value) || !/续|延长|追加/u.test(end.value))
            return;
    }
    else if (base.size !== 1 || !/剩|余/u.test(q) || !/[每一1]/u.test(end.value))
        return;
    const matches = new Set([...uses(unit), ...(unit === '克' ? uses('斤') : [])]);
    const bridge = [...matches].filter((r) => r !== start &&
        r !== end &&
        (timed
            ? period.exec(r.value)?.[1] === unit && !instant.test(r.value)
            : measures(r.value).has(unit)));
    if (bridge.length !== 1 || bridge[0].at <= start.at || bridge[0].at >= end.at)
        return;
    const middle = bridge[0].value;
    if (timed) {
        if (!middle.match(/[订住租借休]/gu)?.some((w) => start.value.includes(w)))
            return;
    }
    else {
        // Only a bare allocation and its rate. A separately named product in
        // the same unit is not a deduction from this stock.
        if (!/^(?:我|刚|刚才|已经|又)*(?:给[^，。]{1,9})?[倒盛分取装用喝舀]了?[0-9一二两三四五六七八九十]+([杯罐瓶袋盒份包])[，,]每\1/u.test(middle) ||
            !/(?:毫升|升|公斤|千克|克|斤|厘米|米)[。.！!]?$/u.test(middle))
            return;
    }
    return bridge[0];
}
// The first and last receipts name different parts of the question.
// Between them accept only a single compatible rate or original duration.
export function measuredSpan(q, labels, uses, timed) {
    const anchors = labels.filter((w) => uses(w).length === 1 && !/^[分秒年月日时点]/u.test(w));
    const ends = [...new Set(anchors.flatMap(uses))].sort((a, b) => a.at - b.at);
    if (ends.length < 2 || ends.length > 3)
        return;
    const start = ends[0], end = ends.at(-1);
    const a = anchors.find((w) => start.value.includes(w)), b = anchors.find((w) => end.value.includes(w));
    if (!a || !b || !independentClues([a, b], q, start.value + ' ' + end.value))
        return;
    let evidence = ends;
    if (ends.length === 3) {
        if (!timed ||
            !q.match(eventDay)?.includes(a) ||
            !instant.test(start.value) ||
            !ends.slice(1).every((r) => interval.test(r.value) && !instant.test(r.value)) ||
            !sharedClues(start.value, q).some((w) => uses(w).length === 2 && ends[1].value.includes(w)) ||
            ends[0].at === ends[1].at ||
            ends[1].at === ends[2].at)
            return;
    }
    else {
        const gap = measuredGap(q, start, end, uses, timed);
        if (!gap)
            return;
        evidence = [start, gap, end];
    }
    if (!coherentGroup(q, evidence.map((r) => r.value)) ||
        evidence.some((r) => r.dialogue || r.value.length > 140))
        return;
    return { evidence, anchors: [a, b] };
}
// Follow a changing subject even when only one endpoint repeats the
// question. Count full phrases in both sources so a date suffix or part
// of a duration cannot turn into an entity. Prefer a longer unique noun.
export function relay(q, labels, uses, timed) {
    const person = /谁|名字|叫什么/u.test(q);
    if (!timed && !person && !/哪|什么/u.test(q))
        return;
    const offset = (s) => interval.test(s) || period.test(s);
    const anchors = labels.filter((w) => uses(w).length === 1 && !/名字|什么|几点|时间/u.test(w));
    const starts = [...new Set(anchors.flatMap(uses))].filter((r) => timed
        ? instant.test(r.value) || offset(r.value)
        : independentClues(anchors.filter((w) => r.value.includes(w)), q, r.value));
    if (starts.length !== 1)
        return;
    const first = starts[0];
    const backwards = timed && !instant.test(first.value);
    const words = (s) => sharedClues(s.replace(/半?(?:个?小时|分钟|刻钟)/gu, ' '), q).filter((w) => !/回去|出来|去年|上回|一起|家里|每天|当天|每次|原来/u.test(w));
    const evidence = [first];
    let closed = true;
    for (const r of evidence) {
        if (r.dialogue || r.value.length > 140)
            return;
        const peers = new Map();
        const strong = new Set();
        for (const w of words(r.value)) {
            if (uses(w).length < 2 || uses(w).length > 4)
                continue;
            const pair = uses(w).filter((t) => t === r || (t.value.length <= 140 && words(t.value).includes(w)));
            if (pair.length !== 2)
                continue;
            for (const t of pair) {
                if (t !== r && r.at === t.at)
                    return;
                if ((backwards ? t.at >= r.at : t.at <= r.at) ||
                    (timed && !instant.test(t.value) && !offset(t.value)))
                    continue;
                const shared = peers.get(t) ?? [];
                shared.push(w);
                peers.set(t, shared);
                if (!timed && independentClues(shared, r.value, t.value))
                    strong.add(t);
                const at = r.value.indexOf(w);
                for (const pos of [at - 1, at]) {
                    const name = r.value.slice(pos, pos + 3);
                    if (/^\p{Script=Han}{3}$/u.test(name) &&
                        !/[的了是在我]/u.test(name) &&
                        t.value.includes(name) &&
                        uses(name).length === 2)
                        strong.add(t);
                }
            }
        }
        if (!peers.size) {
            // A fork is not a terminal fact just because neither successor
            // qualifies as a unique pair.
            if (!timed && words(r.value).some((w) => uses(w).filter((t) => t.at > r.at).length > 1))
                return;
            break;
        }
        // A mere word in common at the end of a complete path cannot
        // justify moving to a new subject.
        if (!timed && closed && !strong.size && evidence.length === 4 && !/叫|名为/u.test(r.value))
            break;
        const next = strong.size ? strong : new Set(peers.keys());
        if (next.size !== 1 || evidence.length === 4)
            return;
        const [row] = next;
        const edge = peers.get(row);
        closed &&= edge.length >= 2 && edge.every((w) => uses(w).length === 2);
        evidence.push(row);
    }
    if (backwards)
        evidence.reverse();
    const lines = evidence.map((r) => r.value);
    if (!coherentGroup(q, lines) || new Set(lines).size !== lines.length)
        return;
    if (timed) {
        if (!instant.test(lines[0]) || !lines.slice(1).every((s) => offset(s) && !instant.test(s)))
            return;
    }
    else if (!closed && (!person || !/叫|名为/u.test(lines.at(-1))))
        return;
    return { evidence, anchors: anchors.filter((w) => first.value.includes(w)).slice(0, 2) };
}
