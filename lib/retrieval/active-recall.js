import { contentWords, offScene, reasoningTask } from '../language/chinese.js';
import { consolidateEpisodes, resolveConsolidatedState, } from '../memory/consolidation.js';
import { selectOnlineEvidence } from './online-selector.js';
import { anchoredEvent, measurementGroup, coherentGroup, conflictsWithEvent, namesActor, readingPath, sameEvent, selectSources, sharedClues, distinctLinks, linkedSources, } from './evidence-pair.js';
import { projectedTime } from '../answer/time-relations.js';
import { groupCheck } from '../answer/cross-reading.js';
import { combinedRate, quantityBridge } from '../answer/quantity-bridge.js';
import { rankStates } from './semantic.js';
import { fitsWholeSources } from '../answer/presentation.js';
function terms(text) {
    const normalized = text.normalize('NFKC').toLowerCase();
    const words = new Set([...contentWords(normalized), ...(normalized.match(/[a-z0-9]+/gu) ?? [])]);
    // Chinese compounds and names can have different token boundaries in a
    // question and an account. Short character pairs keep that signal.
    for (const [run] of normalized.matchAll(/\p{Script=Han}{2,}/gu)) {
        for (let i = 1; i < run.length; i++)
            words.add(run.slice(i - 1, i + 1));
    }
    return words;
}
function rareTermRank(text, rows) {
    const query = terms(text);
    const matches = rows.map((row) => {
        const tokens = terms([row.cue, row.value].filter(Boolean).join(' '));
        return { key: row.key, matched: [...query].filter((word) => tokens.has(word)) };
    });
    const frequency = new Map();
    for (const row of matches) {
        for (const term of row.matched)
            frequency.set(term, (frequency.get(term) ?? 0) + 1);
    }
    return matches
        .filter((row) => row.matched.length)
        .map((row) => ({
        key: row.key,
        score: row.matched.reduce((sum, term) => sum + Math.log1p((rows.length - frequency.get(term) + 0.5) / (frequency.get(term) + 0.5)), 0),
    }))
        .sort((a, b) => b.score - a.score);
}
function nominate(text, rows, dense = []) {
    const byKey = new Map(rows.map((row) => [row.key, row]));
    const scores = new Map();
    for (const ranking of [rareTermRank(text, rows), dense ?? []]) {
        ranking.forEach(({ key }, index) => {
            if (byKey.has(key))
                scores.set(key, (scores.get(key) ?? 0) + 1 / (16 + index));
        });
    }
    return [...scores].sort((a, b) => b[1] - a[1]).map(([key]) => byKey.get(key));
}
function usableObservation(row, excludedKeys) {
    return (!excludedKeys.has(row.key) &&
        row.linkedKeys.every((key) => !excludedKeys.has(key)) &&
        (!excludedKeys.size || row.linkedKeys.length > 0));
}
// These three lists have different admission rules. A weak vector match
// must not crowd a cross-session state and all its sources out of the pool.
function hasEvidence(row) {
    return Boolean(row.evidence?.length);
}
function interleave(lists, limit) {
    const output = [];
    const keys = new Set(), sources = new Set();
    for (let i = 0; lists.some((list) => i < list.length) && output.length < limit; i++) {
        for (const list of lists) {
            const row = list[i];
            if (!row || keys.has(row.key) || output.length >= limit)
                continue;
            if (row.evidence.every((e) => sources.has(e.id)))
                continue;
            output.push(row);
            keys.add(row.key);
            row.evidence.forEach((e) => sources.add(e.id));
        }
    }
    return output;
}
export function localReading(options, extended) {
    return prepareReading(options, extended)?.local;
}
export async function archiveReading(options, extended) {
    const pending = prepareReading(options, extended);
    return pending?.rank ? pending.rank() : pending?.local;
}
// Compare near neighbours within one authorized pool. An uncommon object
// or role in the leading source can connect another account to the question.
// Preserve close alternatives instead of breaking a tie in favour of recency.
function neighbours(text, rows, ranked, local) {
    if (ranked.length < 2 || ranked[0].score === ranked.at(-1)?.score)
        return;
    const values = new Map(rows.map((r) => [r.key, r.value]));
    const best = ranked[0];
    const anchor = values.get(best.key);
    const bridges = sharedClues(anchor, text);
    const missing = reasoningTask(text) === 'time' ? sharedClues(text, anchor) : [];
    const identity = reasoningTask(text) === 'identity';
    const related = identity
        ? distinctLinks(bridges, rows.filter((r) => r.key !== best.key).map((r) => r.value))
        : undefined;
    if (best.score < 0.5)
        return;
    // A total and its adjustments can use different verbs. Reward a repeated
    // subject in the question and at least three admitted records. A day or a
    // unit alone must not bring unrelated quantities into the same account.
    const subject = !identity && rows.length > 4
        ? [...text.matchAll(/(?=(\p{Script=Han}{3}))/gu)]
            .map((m) => m[1])
            .filter((s) => !/[的了我你他她这那个天周昨今几多少每]|分钟|小时|千克|公斤|厘米|毫升/u.test(s) &&
            rows.filter((r) => r.value.includes(s)).length >= 3)
        : [];
    // An explicit alias can give a roster a place even when it shares
    // no event terms. An indirect clue can only promote a nearby match.
    const ordered = ranked
        .slice(1)
        .flatMap(({ key, score: raw }) => {
        const value = values.get(key);
        const alias = identity && namesActor(anchor, value);
        const unique = related?.has(value);
        const floor = alias ? 0.35 : unique ? 0.5 : Math.max(0.5, best.score - 0.25);
        if (raw < floor)
            return [];
        const links = bridges.filter((w) => value.includes(w)).length;
        // A route or lead time may only share its destination with the
        // departure record. Prefer a linked row that covers a missing term.
        const complement = links && missing.some((w) => value.includes(w));
        const bonus = Math.min(2, links) * 0.05 +
            (unique || complement || subject.some((s) => value.includes(s)) ? 0.1 : 0);
        return [{ key, raw, score: alias ? best.score : raw + bonus }];
    })
        .sort((a, b) => b.score - a.score);
    if (!ordered.length)
        return;
    const keep = [ordered[0]];
    for (const next of ordered.slice(1, 3)) {
        // Matching a role boosts order but must not manufacture a gap in
        // the underlying similarity (e.g. two tariffs and one usage record).
        const previous = keep.at(-1);
        if (previous.score - next.score > 0.1 && previous.raw - next.raw > 0.1)
            break;
        // A lower-ranked extra from a different event must not invalidate
        // an otherwise coherent set. Keep conflicts among local sources
        // intact for the final event check.
        if (!local.includes(next.key) &&
            !sameEvent([anchor, ...keep.map((r) => values.get(r.key)), values.get(next.key)]))
            break;
        keep.push(next);
    }
    if (ordered[3] && keep.length === 3 && ordered[2].score === ordered[3].score)
        return;
    return new Set([best.key, ...keep.map((r) => r.key)]);
}
// Processing a portion after it leaves the stock is not a second withdrawal.
// Keep this as reading guidance, never an asserted balance or a new source.
export function remainderHint(q, rows) {
    if (rows.length !== 3 || !/(?:剩|余).{0,18}(?:多少|几)(?:厘米|米|毫升|升|千克|公斤|克)/u.test(q))
        return;
    const [base, part, rest] = rows.toSorted((a, b) => a.at - b.at);
    const lines = [base.value, part.value, rest.value];
    const unit = /(?:一共|总共|共有|总计).{1,18}(?:裁|剪|切|锯|分|装).{1,10}(每[根条段片块张袋盒包杯桶罐份瓶组卷支])/u.exec(base.value)?.[1];
    if (base.at < part.at &&
        part.at < rest.at &&
        unit &&
        /[裁剪切锯分装]好.{0,12}(每\p{Script=Han}).{0,6}(?:剪短|裁短|锯短|切掉|倒掉|用掉|扔掉)/u.exec(part.value)?.[1] === unit &&
        /(?:剩|余).{1,24}(?:剪|裁|切|锯|取|拿|倒|用)了/u.test(rest.value) &&
        !lines.some((s) => /[退放倒补还送]回|重新|假设|如果|并未|没有/u.test(s)) &&
        coherentGroup(q, lines) &&
        sharedClues(q, '').some((w) => lines.every((s) => s.includes(w))))
        return '统一单位。若是同一批，先从总量扣除份数乘以最初每份用量，再扣从余量另取的量。已分出部分的损耗不能重复扣除。只答结果，依据不足答不知道。';
}
// Admission is identical for lexical and semantic selection. A partial group
// must never survive a change of visibility, a deletion or a budget failure.
function prepareReading({ engine, read, live, signal, revision, semantic }, extended) {
    if (read.subject !== read.speaker ||
        read.audience?.length !== 1 ||
        read.audience[0] !== read.subject)
        return;
    read = { ...read, audience: [read.subject] };
    const now = () => (live ? { ...read, at: Date.now() } : read);
    const observations = engine.listObservations(now());
    const values = observations.map((r) => r.value);
    const kind = reasoningTask(read.text);
    // A scheduled correction can become visible without another write.
    const current = () => {
        const query = now();
        if (live && engine.boundaryDecision(query))
            return false;
        const visible = engine.listObservations(query);
        return (revision === engine.revision() &&
            visible.length === observations.length &&
            visible.every((r, i) => r.id === observations[i].id &&
                r.at === observations[i].at &&
                r.value === observations[i].value));
    };
    const veto = { direct: true, resolve: () => null };
    const choice = (ids, rateChecked = false) => {
        const rows = ids.map((i) => observations[i]);
        // A partial group can imply a false balance. Block later passage and
        // selector fallbacks from silently narrowing this known set.
        const quotes = rows.map((r) => r.value);
        if (!fitsWholeSources(quotes))
            return veto;
        const topics = contentWords(read.text);
        const direct = (extended && observations.length > 12) ||
            ids.length > 2 ||
            // Keep a locally checkable pair intact instead of mixing in profile fields.
            (extended && kind === 'quantity' && !!quantityBridge(read.text, quotes)) ||
            observations.some((r, i) => !ids.includes(i) && topics.some((word) => r.value.includes(word)));
        const resolve = () => {
            signal?.throwIfAborted();
            if (!current())
                return null;
            const intent = kind === 'quantity' && !rateChecked && remainderHint(read.text, rows);
            return {
                action: 'explicit',
                reason: 'mind_evidence',
                tentative: true,
                key: rows[0].key,
                ...(rateChecked && { rateChecked }),
                ...(intent && { intent }),
                value: null,
                evidence: rows.map(({ id, at, value }) => ({ id, at, text: value, sourceForm: 'whole' })),
            };
        };
        return { direct, resolve };
    };
    const ids = selectSources(read.text, values, extended, 'local', groupCheck);
    if (ids && !ids.length)
        return { local: veto };
    const local = ids && choice(ids);
    if (!extended || !semantic?.model || observations.length <= 12 || local === veto)
        return { local };
    // Keep a complete local inventory history together. Ranking a subset
    // could silently discard one of several movements of the same stock.
    const group = ids && ids.length > 2;
    if (group &&
        groupCheck(read.text, ids.map((i) => values[i])))
        return { local };
    const candidates = selectSources(read.text, values, true, 'rank');
    if (candidates && !candidates.length)
        return { local: veto };
    // A refund can be the least similar line in a bill. When both routes
    // nominate exactly the same ledger, never let ranking drop a credit.
    if (group &&
        kind === 'quantity' &&
        !semantic.rerank &&
        semantic.evidenceMinScore == null &&
        candidates?.length === ids.length &&
        ids.every((i) => candidates.includes(i)) &&
        ids.some((i) => /退[了回].{1,10}元/u.test(values[i])))
        return { local };
    if (kind !== 'identity' && !semantic.rerank && semantic.evidenceMinScore == null) {
        const joined = measurementGroup(read.text, values, candidates);
        if (joined) {
            const scope = kind === 'quantity' && candidates && anchoredEvent(read.text, values, candidates);
            return {
                local: choice(joined, !!scope && scope.length === joined.length && scope.every((i) => joined.includes(i))),
            };
        }
    }
    if (group && kind === 'quantity' && !/多少钱|多少元|价格|花了多少/u.test(read.text))
        return { local };
    if (!candidates ||
        candidates.length < 2 ||
        (ids?.length === 2 && candidates.every((i) => ids.includes(i))))
        return { local };
    if ((kind === 'time' || kind === 'duration') &&
        !semantic.rerank &&
        semantic.evidenceMinScore == null) {
        const proof = projectedTime(read.text, values);
        if (proof && coherentGroup(read.text, proof.lines)) {
            const related = proof.lines.map((s) => values.indexOf(s));
            if (related.every((id) => candidates.includes(id)))
                return { local: choice(related, true) };
        }
    }
    if (!group &&
        kind &&
        kind !== 'identity' &&
        !semantic.rerank &&
        semantic.evidenceMinScore == null) {
        const scope = anchoredEvent(read.text, values, candidates);
        if (scope && (!ids || ids.every((i) => scope.includes(i)))) {
            const lines = scope.map((i) => values[i]);
            const check = kind === 'quantity' ? combinedRate(read.text, lines) : groupCheck(read.text, lines);
            if (check)
                return { local: choice(scope, kind === 'quantity') };
        }
    }
    const rank = async () => {
        const states = candidates.map((i) => observations[i]);
        const ranked = await rankStates({
            states,
            text: read.text,
            config: semantic,
            signal,
            isCurrent: current,
        });
        signal?.throwIfAborted();
        if (!current())
            return veto;
        const original = ids?.map((i) => observations[i].key) ?? [];
        const keys = ranked && neighbours(read.text, states, ranked, original);
        if (!keys)
            return local;
        // Retain competing assignments before trying to complete their links.
        if (group && kind === 'identity' && [...keys].every((k) => original.includes(k))) {
            if (!ids.every((i) => candidates.includes(i)))
                return local;
            for (const key of original)
                keys.add(key);
        }
        if (ranked && !semantic.rerank && semantic.evidenceMinScore == null) {
            // Two overlapping pairs may be the two halves of the same chain.
            // Their shared row has to be its middle, with no rival for either link.
            if (kind === 'identity' &&
                ids?.length === 2 &&
                keys.size === 2 &&
                ids.every((i) => candidates.includes(i))) {
                const shared = ids.filter((i) => keys.has(observations[i].key));
                const union = candidates.filter((i) => keys.has(observations[i].key) || ids.includes(i));
                if (shared.length === 1 && union.length === 3) {
                    const lines = union.map((i) => values[i]);
                    const path = readingPath(read.text, lines);
                    if (path?.joined &&
                        union[path.order[1]] === shared[0] &&
                        sameEvent(lines) &&
                        !values.some((s, i) => !union.includes(i) && path.pivots.some((w) => s.includes(w))))
                        return choice(union);
                }
            }
            // A cohesive local pair describes the event and an unnamed actor.
            // A single eligible roster can complete it even if it scored below a
            // generic description of the event. Never choose between two rosters.
            if (kind === 'identity' &&
                ids?.length === 2 &&
                ids.every((i) => candidates.includes(i)) &&
                keys.size <= 2 &&
                [...keys].every((k) => original.includes(k))) {
                const pair = ids.map((i) => values[i]);
                const next = candidates.filter((i) => {
                    if (ids.includes(i))
                        return false;
                    const path = readingPath(read.text, [...pair, values[i]]);
                    return (path?.order[2] === 2 &&
                        path.joined &&
                        !values.some((s, j) => j !== i && !ids.includes(j) && s.includes(path.pivots[1])));
                });
                if (next.length === 1)
                    return choice([...ids, next[0]]);
            }
            const byKey = new Map(states.map((s) => [s.key, s.value]));
            // For a full roster, let the last semantic neighbour compete with
            // the missing link between the other three. Never split a local group.
            const last = keys.size === 4 && kind === 'identity' && !group ? [...keys].at(-1) : undefined;
            const anchors = [...keys].filter((k) => k !== last).map((k) => byKey.get(k));
            const dense = ranked
                .slice(0, 4)
                .filter((r) => r.score >= 0.5)
                .map((r) => byKey.get(r.key));
            if (anchors.length < 4) {
                const links = linkedSources(read.text, anchors, values, dense, new Set(byKey.values()));
                if (last && links.length && !original.includes(last))
                    keys.delete(last);
                for (const row of states)
                    if (keys.size < 4 && links.includes(row.value))
                        keys.add(row.key);
            }
        }
        const kept = candidates.filter((i) => keys.has(observations[i].key));
        return sameEvent(kept.map((i) => values[i])) ? choice(kept) : local;
    };
    return { local, rank };
}
// A narrower selection cannot cut an intermediate link (see the final
// check below). When exclusive links already connect the entire reading
// there is no legal subset to ask for. A third mention keeps the review.
function inseparable(q, lines, visible) {
    const words = lines.map((s) => sharedClues(s, q));
    const group = new Set([0]);
    for (const i of group)
        for (const [j, terms] of words.entries()) {
            if (group.has(j))
                continue;
            if (terms.some((w) => words[i].includes(w) && visible.filter((r) => r.value.includes(w)).length === 2))
                group.add(j);
        }
    return group.size === lines.length;
}
// An arithmetic review may add a premise, never discard an adjustment.
// Attribution reviews may instead narrow an existing group.
export async function reviewReading(draft, { engine, read, revision, live, semantic, ...route }) {
    const rows = [...draft.evidence];
    const lines = rows.map((e) => e.text);
    const task = reasoningTask(read.text);
    const extend = rows.length === 2 || (task && task !== 'identity');
    if (rows.some((e) => e.excerpt && e.excerpt !== e.text))
        return draft;
    if (extend) {
        if (!semantic ||
            !route.llm ||
            rows.length < 2 ||
            rows.length >= 4 ||
            draft.rateChecked ||
            groupCheck(read.text, lines) ||
            (task === 'quantity' && quantityBridge(read.text, lines)))
            return draft;
    }
    else if (!coherentGroup(read.text, lines))
        return draft;
    const supplement = extend ? await import('./linked-neighbours.js') : null;
    const snapshot = () => new Map(engine.listObservations(live ? { ...read, at: Date.now() } : read).map((r) => [r.id, r]));
    const initial = snapshot();
    const current = () => {
        if (revision !== engine.revision() ||
            engine.boundaryDecision(live ? { ...read, at: Date.now() } : read))
            return false;
        const visible = live ? snapshot() : initial;
        // A scheduled correction or expiry may change the pool without a write.
        if (supplement &&
            live &&
            (visible.size !== initial.size ||
                [...initial].some(([id, r]) => visible.get(id)?.value !== r.value || visible.get(id)?.at !== r.at)))
            return false;
        return rows.every((e) => {
            const r = visible.get(e.id);
            return r && !r.dialogue && r.at === e.at && r.value === e.text;
        });
    };
    if (!current())
        return null;
    if (!extend &&
        semantic &&
        initial.size > 63 &&
        inseparable(read.text, lines, [...initial.values()]))
        return draft;
    if (supplement && semantic) {
        const more = await supplement.missingPremises(read.text, [...initial.values()], rows.map((e) => initial.get(e.id)), semantic, current, route.signal);
        if (!more)
            return null;
        rows.push(...more.map(({ id, at, value }) => ({ id, at, text: value })));
        if (!current())
            return null;
        if (!more.length)
            return draft;
    }
    const choice = await selectOnlineEvidence({
        ...route,
        text: read.text,
        maxSelected: 4,
        singlePass: true,
        isCurrent: current,
        candidates: rows.map((e, i) => ({
            key: String(i),
            kind: 'observation',
            mode: 'explicit',
            value: e.text,
            evidence: [e],
        })),
    });
    if (!current())
        return null;
    if (!choice)
        return draft;
    if (choice.use === 'clarify')
        return { action: 'clarify', reason: 'selector_uncertain', evidence: [] };
    if (choice.use === 'skip')
        return { action: 'skip', reason: 'mind_abstained', evidence: [] };
    if (extend) {
        if (choice.use !== 'explicit' || !draft.evidence.some((e) => choice.sourceIds.includes(e.id)))
            return draft;
        const extra = rows.slice(lines.length).filter((e) => choice.sourceIds.includes(e.id));
        if (!extra.length || !sameEvent(extra.map((e) => e.text)))
            return draft;
        const evidence = [...draft.evidence, ...extra].sort((a, b) => a.at - b.at);
        if (evidence.length > 4 || !fitsWholeSources(evidence.map((e) => e.text)))
            return draft;
        return {
            ...draft,
            reason: 'mind_evidence',
            intent: choice.intent,
            evidence: evidence.map((e) => ({ ...e, sourceForm: 'whole' })),
        };
    }
    if (choice.sourceIds.length < 2 || choice.sourceIds.length >= rows.length)
        return draft;
    const evidence = choice.keys.map((k) => rows[Number(k)]);
    // A rival sharing an intermediate name or object can change the answer.
    // A model's preference for one of them does not resolve that ambiguity.
    if (rows.some((row) => !evidence.includes(row) &&
        sharedClues(row.text, read.text).some((w) => evidence.some((e) => e.text.includes(w)))))
        return draft;
    if (evidence.length === 2 &&
        !sharedClues(evidence[0].text, read.text).some((w) => evidence[1].text.includes(w)))
        return draft;
    return { ...draft, key: initial.get(evidence[0].id).key, evidence };
}
/** Ask the turn model to choose among scoped states and episodes. A null
 * result means that the ordinary store should answer this request instead. */
export async function activeRecall({ engine, read, llm, provider, model, sessionId, signal, recent, states, denseStates, semantic, excludedKeys, live, revision, timeoutMs, allowFact = true, scene = false, fallback, evidenceSelector = true, }) {
    if (evidenceSelector === false)
        return fallback?.() ?? null;
    if (!llm || !provider || !model)
        return null;
    const adaptive = evidenceSelector === 'adaptive' &&
        read.speaker === read.subject &&
        read.audience?.length === 1 &&
        read.audience[0] === read.subject;
    const now = () => (live ? { ...read, at: Date.now() } : read);
    const current = () => revision === engine.revision();
    const observations = engine
        .listObservations(read)
        .filter((row) => usableObservation(row, excludedKeys));
    const observationById = new Map(observations.map((row) => [row.id, row]));
    const structured = states
        .filter(hasEvidence)
        .filter((row) => row.kind !== 'episode' && row.kind !== 'boundary');
    const dense = semantic && semantic.observationSearch !== false && observations.length
        ? await rankStates({ states: observations, text: read.text, config: semantic, signal })
        : [];
    if (!current())
        return null;
    const snapshot = observations.length && !excludedKeys.size
        ? await consolidateEpisodes({
            engine,
            read,
            signal,
            hints: engine.topicHints(read),
            includeOlderStates: adaptive,
        })
        : { states: [] };
    if (!current())
        return null;
    const derived = snapshot.states.flatMap((state) => {
        if (!state.sourceIds.length || !state.sourceIds.every((id) => observationById.has(id)))
            return [];
        const evidence = state.sourceIds
            .map((id) => {
            const row = observationById.get(id);
            return { id, at: row.at, text: row.value };
        })
            .reverse();
        return [{ ...state, evidence }];
    });
    const episodes = nominate(read.text, observations, dense).map((row) => ({
        ...row,
        mode: 'explicit',
        evidence: [{ id: row.id, at: row.at, text: row.value }],
    }));
    const candidates = interleave([
        [...nominate(read.text, derived), ...derived],
        [...nominate(read.text, structured, denseStates), ...structured],
        episodes,
        // A private archive is optional. Still allow eligible episodic states
        // when retention is disabled or a profile predates raw observations.
        states.filter(hasEvidence).filter((row) => row.kind === 'episode'),
    ], 12);
    if (!candidates.length)
        return null;
    const stillEligible = () => {
        if (!current())
            return false;
        if (!live)
            return true;
        // Wall-clock expiry and a scheduled correction can take effect without
        // any database write. Recheck before and after the provider request.
        const at = now();
        const visible = new Map(engine.listObservations(at).map((row) => [row.id, row.value]));
        const fields = engine.listStates({ ...at, limit: 64, includeEvidence: true });
        return candidates.every((row) => row.sourceIds || row.kind === 'observation'
            ? row.evidence.every((e) => visible.get(e.id) === e.text)
            : fields.some((s) => s.key === row.key &&
                s.value === row.value &&
                s.mode === row.mode &&
                s.evidence?.[0]?.id === row.evidence[0].id));
    };
    const proposal = await selectOnlineEvidence({
        llm,
        provider,
        model,
        sessionId,
        signal,
        text: read.text,
        recent,
        candidates,
        isCurrent: stillEligible,
        maxSelected: adaptive && allowFact && !scene ? 4 : 2,
        singlePass: adaptive,
        timeoutMs,
        allowFact,
        behaviorOnly: scene && candidates.some((row) => row.mode === 'adapt'),
    });
    if (!current())
        return null;
    if (!proposal)
        return fallback?.() ?? null;
    const clarify = { action: 'clarify', reason: 'selector_uncertain', evidence: [] };
    const skip = {
        action: 'skip',
        reason: proposal.veto ?? 'mind_abstained',
        evidence: [],
    };
    if (proposal.use === 'skip')
        return skip;
    if (proposal.use === 'clarify')
        return clarify;
    const query = now(), sourceIds = new Set(proposal.sourceIds);
    const visible = new Map(engine
        .listObservations(query)
        .filter((row) => usableObservation(row, excludedKeys))
        .map((row) => [row.id, row]));
    const evidence = new Map();
    for (const key of proposal.keys) {
        const row = candidates.find((item) => item.key === key);
        if (!row || excludedKeys.has(key))
            return null;
        if (row.sourceIds) {
            const state = snapshot.states.find((s) => s.key === key);
            if (!state)
                return null;
            const hit = resolveConsolidatedState({ engine, read: query, state });
            if (!hit || hit.value !== row.value || proposal.use !== 'explicit')
                return null;
            for (const item of hit.support)
                evidence.set(item.id, { ...item, sourceForm: 'whole' });
        }
        else if (row.kind === 'observation') {
            if (conflictsWithEvent(read.text, row.value))
                return skip;
            if (!row.id ||
                proposal.use !== 'explicit' ||
                !sourceIds.has(row.id) ||
                visible.get(row.id)?.value !== row.value)
                return null;
            if (!evidence.has(row.id))
                evidence.set(row.id, row.evidence[0]);
        }
        else {
            const hit = engine.recall({ ...query, selection: { keys: [key], source: 'semantic' } });
            if (hit.reason === 'conflicting_evidence')
                return clarify;
            if (hit.value !== row.value ||
                !hit.evidence.some((e) => sourceIds.has(e.id)) ||
                hit.action !== row.mode)
                return null;
            if (hit.action === 'adapt') {
                if (proposal.use !== 'adapt' || proposal.keys.length !== 1 || offScene(query.text))
                    return skip;
                return { ...hit, grounding: 'mind_scene' };
            }
            if (proposal.use !== 'explicit')
                return null;
            if (proposal.keys.length === 1 && row.kind !== 'episode')
                return hit;
            for (const e of row.evidence)
                if (sourceIds.has(e.id) && !evidence.has(e.id))
                    evidence.set(e.id, e);
        }
    }
    // The option limit applies to selections. One state can have several sources.
    if (!evidence.size)
        return null;
    if (adaptive && proposal.keys.length > 2) {
        const lines = [...evidence.values()].map((e) => e.text);
        if (!fitsWholeSources(lines) || !sameEvent([read.text, ...lines]))
            return skip;
    }
    return {
        action: 'explicit',
        reason: 'mind_evidence',
        tentative: true,
        key: proposal.keys[0],
        value: null,
        evidence: [...evidence.values()],
        intent: proposal.intent,
    };
}
