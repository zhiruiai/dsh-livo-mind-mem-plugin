import { asksAboutHistory, compoundField, declinesHistory, externalAction, wantsSource, } from './turn-intent.js';
import { chineseNomination, currentCorrection, sourceForRequest } from './chinese-nomination.js';
import { currentTopic, needsCurrentTopic } from './current-topic.js';
import { planTurn } from './reasoner.js';
import { extractFacts, isConversationStatement } from '../memory/engine.js';
import { offScene } from '../language/chinese.js';
import { schedulePeriod } from '../language/chinese-factual-evidence.js';
import { isChineseTurn } from '../answer/presentation.js';
import { parseBoundaries, sensitiveBoundaryInput } from '../language/boundaries.js';
import { factualQuestion, rankPassages } from './passage-recall.js';
import { personalRecord } from '../language/personal-record.js';
import { isSceneReport } from '../language/cue-agreement.js';
import { attributedEvidence, differentOwner, foreignProfileQuestion, } from '../language/attributed-claims.js';
import { chineseDialogueRecall, recentSpeechEvidence, speechReference, } from '../language/dialogue.js';
import { quotedDialogueSource } from '../memory/extraction.js';
import { conditionalRecord } from '../language/conditional-record.js';
import { conditionalLookup, matchingProcedure } from './conditional-recall.js';
import { requiresPlan } from '../language/derived-answer.js';
import { asksEndTime } from '../language/duration-plan.js';
import { linkedQuestion, linkedRecall } from './linked-recall.js';
import { withdrawnSchedule } from '../language/revision-chain.js';
import { namedItem } from '../language/scoped-attributes.js';
import { reminderLookup } from '../language/current-settings.js';
import { joinedLookup } from '../language/joined-rules.js';
import { aggregateOnly, individualCostQuestion } from '../language/aggregate-only.js';
import { dialogueWindow } from './dialogue-window.js';
import { singleSpeakerRecall } from './single-speaker-recall.js';
import { historicalSpeakerPassage, retrospectiveSpeaker } from './history-passage.js';
// A literal ownership/commitment declaration is independently grounded even
// when a small model missed it. All other model abstentions remain binding.
export function factsForTurn(text, plan, direct = extractFacts(text)) {
    // An attributed calendar or diary entry may describe what someone else
    // said or did. Its export heading is never a mutable personal attribute.
    // Keep the original in the caller's opted-in, scoped observation store.
    if (personalRecord(text) || quotedDialogueSource(text) || conditionalRecord(text))
        return [];
    return direct.length ? direct : plan?.facts;
}
export function factsForWrite(engine, read, plan) {
    return factsForTurn(read.text, plan, engine.extractFacts(read));
}
function dialogueDecision(evidence) {
    return {
        reason: 'passage_recall',
        action: 'explicit',
        tentative: true,
        key: evidence[0].key,
        value: null,
        evidence: evidence.map((row) => ({ id: row.id, at: row.at, text: row.value })),
    };
}
// Same turn-level selector for the plugin and replay/evaluation. A replay
// supplies its historical cutoff; a live request rechecks at admission time.
export async function selectMemory({ engine, read, llm, provider, model, sessionId, signal, recent = [], reasoner = true, mind = reasoner, semantic, excludedKeys = new Set(), suppressHistory = false, live = false, }) {
    signal?.throwIfAborted();
    const early = (result) => ({ result, plan: null, states: [] });
    const skipped = {
        action: 'skip',
        reason: 'no_usable_evidence',
        key: null,
        value: null,
        evidence: [],
    };
    // A just-stated rule is staged by the host and committed by its session
    // event. Never invoke a model with the source or offer obsolete permission
    // while the current message is withdrawing it.
    if (parseBoundaries(read.text).length)
        return early(skipped);
    if (!suppressHistory) {
        const governed = engine.boundaryDecision(read);
        if (governed)
            return early(governed.key != null && excludedKeys.has(governed.key) ? skipped : governed);
    }
    if (sensitiveBoundaryInput(read.text))
        return early(skipped);
    suppressHistory ||= declinesHistory(read.text);
    const revision = engine.revision();
    const chinese = isChineseTurn(read.text);
    const passage = async () => {
        const passages = await rankPassages({
            engine,
            read,
            semantic,
            signal,
            excludedKeys,
            live,
            revision,
        });
        if (revision !== engine.revision())
            return early(skipped);
        if (passages.length)
            return early({
                action: 'explicit',
                reason: passages.some((p) => 'dialogue' in p && p.dialogue)
                    ? 'dialogue_excerpt'
                    : 'passage_recall',
                key: passages[0].key,
                tentative: true,
                value: null,
                evidence: passages.map((p) => ({ id: p.id, at: p.at, text: p.text, excerpt: p.quote })),
            });
    };
    if (chinese && !suppressHistory && needsCurrentTopic(read.text)) {
        const topic = currentTopic(read.text, engine.listObservations(read));
        if (topic) {
            if (!topic.hasEvidence)
                return early(skipped);
            if (topic.initialAnswer &&
                (mind || semantic) &&
                read.audience.length === 1 &&
                read.audience[0] === read.subject &&
                read.speaker === read.subject &&
                !excludedKeys.size &&
                semantic?.observationSearch !== false &&
                !externalAction(read.text))
                return early(dialogueDecision([topic.initialAnswer]));
            read = { ...read, conversationStart: topic.start };
            // In-process recent strings have no source timestamps. The persisted
            // post-change rows supply the context in this branch, including on restart.
            recent = [];
        }
    }
    // A question about an earlier arrangement can look like a request to
    // perform it. Only quote a procedure whose subject and condition are both
    // present in this turn, after checking the owner's active rules.
    if (chinese &&
        (mind || semantic) &&
        semantic?.observationSearch !== false &&
        !suppressHistory &&
        !excludedKeys.size &&
        read.subject === read.speaker &&
        !externalAction(read.text)) {
        const lookup = conditionalLookup(read.text);
        const linkQuestion = Boolean(reminderLookup(read.text)) ||
            joinedLookup(read.text) ||
            (linkedQuestion(read.text) && factualQuestion(read.text, true));
        if (lookup || linkQuestion) {
            const query = live ? { ...read, at: Date.now() } : read;
            if (linkQuestion &&
                /时间|日期|时刻/u.test(query.text) &&
                withdrawnSchedule(query.text, engine.listObservations(query)))
                return early(skipped);
            const local = engine.recall(query);
            // A promoted start time can look like a direct answer to an end-time
            // question. Keep an explicit finish, otherwise require both operands.
            const needPlan = linkQuestion &&
                (requiresPlan(query.text) ||
                    (asksEndTime(query.text) && !local.evidence.some((e) => /结束|下课|散场/u.test(e.text))));
            // Consolidation can promote an item name to a direct field. Keep the
            // concise answer only when the original observation still agrees.
            const subject = namedItem(query.text);
            const directName = subject &&
                local.grounding === 'direct' &&
                local.key === subject + '的名字' &&
                local.evidence.length === 1;
            if (linkQuestion &&
                (needPlan ||
                    local.reason === 'no_usable_evidence' ||
                    local.kind === 'episode' ||
                    local.reason === 'ambiguous_topic' ||
                    (local.reason === 'supported_memory' &&
                        (local.grounding !== 'direct' || directName) &&
                        local.action === 'explicit'))) {
                const linked = linkedRecall(engine, query);
                if (linked === 'unavailable' || revision !== engine.revision())
                    return early(skipped);
                if (linked === 'conflict')
                    return early({ ...skipped, action: 'clarify', reason: 'conflicting_evidence' });
                if (linked &&
                    (!directName ||
                        (linked.answer === local.value &&
                            linked.evidence.length === 1 &&
                            linked.evidence[0].id === local.evidence[0].id)))
                    return early({ ...dialogueDecision(linked.evidence), reason: 'linked_recall' });
            }
            // A failed multi-record calculation must not fall through to a
            // single receipt, window or old question in semantic recall.
            if (needPlan)
                return early(skipped);
            if (lookup &&
                ((local.action === 'skip' && local.reason === 'no_usable_evidence') ||
                    local.kind === 'episode')) {
                const matched = matchingProcedure(lookup, engine.listObservations(query));
                if (matched === 'conflict')
                    return early({ ...skipped, action: 'clarify', reason: 'conflicting_evidence' });
                if (matched && revision === engine.revision())
                    return early({ ...dialogueDecision([matched]), reason: 'procedure_recall' });
            }
        }
    }
    // Exact entity and predicate matches are resolved on the same authorized
    // original observations that passage retrieval uses. Do not reconstruct
    // a quote from an adapt-only or excluded state.
    if (chinese &&
        (mind || semantic) &&
        !suppressHistory &&
        !excludedKeys.size &&
        semantic?.observationSearch !== false &&
        !externalAction(read.text) &&
        (factualQuestion(read.text, Boolean(semantic)) ||
            /^(?:请)?(?:介绍|描述)(?:一下)?[\p{Script=Han}]{2,8}[？?。]?$/u.test(read.text))) {
        const query = live ? { ...read, at: Date.now() } : read;
        const local = engine.recall(query);
        if (!['current_instruction', 'conflicting_evidence', 'confirm_external_action'].includes(local.reason) &&
            local.action !== 'adapt') {
            const observations = engine.listObservations(query);
            if (!excludedKeys.size && local.grounding !== 'direct' && individualCostQuestion(read.text)) {
                const archive = engine.completeLookupSources(query);
                if (archive && revision === engine.revision() && aggregateOnly(read.text, archive))
                    return early({ ...skipped, reason: 'aggregate_only' });
            }
            if (read.speaker === read.subject &&
                read.audience.length === 1 &&
                read.audience[0] === read.subject &&
                local.grounding !== 'direct' &&
                differentOwner(read.text, observations))
                return early({ ...skipped, reason: 'different_owner' });
            const speech = speechReference(read.text);
            const utterance = speech &&
                recentSpeechEvidence(speech, observations, Math.min(query.at, query.asOf ?? query.at));
            // A request to quote a specific speaker cannot use a different speaker's
            // text, even when their embeddings are indistinguishable.
            if (speech?.explicit) {
                if (!utterance?.length)
                    return early(skipped);
                const decision = dialogueDecision(utterance);
                if (!speech.meaning && utterance.length === 1)
                    decision.reason = 'speaker_quote';
                return early(decision);
            }
            if (semantic &&
                query.audience?.length === 1 &&
                query.audience[0] === query.subject &&
                retrospectiveSpeaker(read.text) &&
                observations.some((row) => quotedDialogueSource(row.value)) &&
                observations.some((row) => !quotedDialogueSource(row.value))) {
                const evidence = await historicalSpeakerPassage(read.text, observations, semantic, signal);
                if (revision !== engine.revision() || !evidence.length)
                    return early(skipped);
                if (live) {
                    const visible = engine.listObservations({ ...read, at: Date.now() });
                    if (!visible.some((row) => row.id === evidence[0].id))
                        return early(skipped);
                }
                return early(dialogueDecision(evidence));
            }
            if (read.speaker === read.subject &&
                read.audience?.length === 1 &&
                read.audience[0] === read.subject &&
                (local.action === 'skip' ||
                    local.reason === 'ambiguous_topic' ||
                    local.kind === 'episode' ||
                    (local.reason === 'supported_memory' && local.grounding !== 'direct'))) {
                const schedule = schedulePeriod(read.text, observations);
                if (schedule === 'conflict')
                    return early({ ...skipped, action: 'clarify', reason: 'conflicting_evidence' });
                if (schedule && revision === engine.revision())
                    return early({ ...dialogueDecision([schedule]), reason: 'schedule_recall' });
            }
            const selected = attributedEvidence(read.text, observations);
            if (selected[0]?.withdrawn)
                return early({
                    action: 'clarify',
                    reason: 'conflicting_evidence',
                    key: null,
                    value: null,
                    evidence: [],
                });
            // In a collection, a name shared with the question identifies a topic,
            // not necessarily its requested predicate. Let the sources compete
            // unless this is a description request or the relation itself matched.
            const topicOnly = selected.length === 1 && selected[0].rank === 1;
            if ((!selected.length || topicOnly) && foreignProfileQuestion(read.text, observations))
                return early(skipped);
            const describe = /^(?:请)?(?:介绍|描述)(?:一下)?/u.test(read.text);
            if (selected.length && !(topicOnly && semantic && observations.length >= 12 && !describe))
                return early({
                    reason: 'attributed_recall',
                    action: 'explicit',
                    tentative: true,
                    key: selected[0].row.key,
                    value: null,
                    evidence: selected.map(({ row }) => ({ id: row.id, at: row.at, text: row.value })),
                });
            const directSource = local.grounding === 'direct' && local.evidence?.length === 1
                ? local.evidence[0].id
                : undefined;
            if (local.grounding !== 'direct' || directSource) {
                const dialogue = chineseDialogueRecall(read.text, observations, directSource);
                if (typeof dialogue === 'string')
                    return early({ ...skipped, action: 'clarify', reason: 'conflicting_evidence' });
                let evidence = dialogue;
                if (semantic && !directSource && dialogue.length < 2) {
                    const window = observations.length === 1
                        ? singleSpeakerRecall(query, observations)
                        : await dialogueWindow({ query, observations, semantic, signal });
                    if (revision !== engine.revision())
                        return early(skipped);
                    if (window.length && (!dialogue.length || window.some((r) => r.id === dialogue[0].id)))
                        evidence = window;
                }
                if (!directSource && !evidence.length && utterance)
                    evidence = utterance;
                if (!directSource &&
                    !evidence.length &&
                    semantic &&
                    query.audience?.length === 1 &&
                    query.audience[0] === query.subject &&
                    observations.length > 12 &&
                    observations.every((row) => quotedDialogueSource(row.value))) {
                    evidence = await historicalSpeakerPassage(read.text, observations, semantic, signal);
                    if (revision !== engine.revision())
                        return early(skipped);
                }
                if (live && evidence.length) {
                    const visible = new Set(engine.listObservations({ ...read, at: Date.now() }).map((r) => r.id));
                    if (!evidence.every((r) => visible.has(r.id)))
                        return early(skipped);
                }
                if (evidence.length)
                    return early(dialogueDecision(evidence));
                // An ungrounded episode search must not resurrect a lone question,
                // ambiguous reference, or retracted utterance as an answer.
                if (semantic &&
                    !directSource &&
                    observations.length &&
                    observations.every((row) => quotedDialogueSource(row.value)) &&
                    !engine.listStates(query).some((s) => s.kind !== 'episode'))
                    return early(skipped);
            }
        }
    }
    // Factual questions and context-sensitive Chinese turns use the evidence
    // selector. Store explicit declarations through the regular write path.
    const useMind = Boolean(mind &&
        chinese &&
        !suppressHistory &&
        llm &&
        provider &&
        model &&
        !externalAction(read.text) &&
        !offScene(read.text) &&
        (wantsSource(read.text) || !engine.extractFacts(read).length));
    if (useMind) {
        const grounded = engine.recall(read);
        if (grounded.action === 'adapt' &&
            grounded.grounding === 'direct' &&
            (grounded.key == null || !excludedKeys.has(grounded.key)) &&
            externalAction(grounded.value ?? ''))
            return early({ ...skipped, action: 'clarify', reason: 'confirm_external_action' });
        if (grounded.reason === 'confirm_external_action' ||
            grounded.reason === 'current_instruction' ||
            grounded.reason === 'conflicting_evidence' ||
            (grounded.grounding === 'direct' && (grounded.key == null || !excludedKeys.has(grounded.key))))
            return early(grounded);
    }
    if (chinese &&
        semantic &&
        !suppressHistory &&
        !externalAction(read.text) &&
        isSceneReport(read.text)) {
        const hit = await engine.matchScene(read, { semantic, signal, excludedKeys, live });
        if (hit && revision === engine.revision())
            return early(hit);
    }
    if (!chinese &&
        semantic &&
        semantic.observationSearch !== false &&
        !suppressHistory &&
        !excludedKeys.size &&
        factualQuestion(read.text)) {
        const local = engine.recall(read);
        // A concrete fact, live agreement or unresolved contradiction takes
        // precedence. Incidental episode hits can compete across the full archive.
        const competingEpisodes = local.reason === 'ambiguous_topic' &&
            !engine
                .listStates({ ...read, limit: 64 })
                .some((s) => s.kind !== 'episode' && (s.lexicalScore ?? 0) >= 0.6);
        if (local.action === 'skip' || local.kind === 'episode' || competingEpisodes) {
            const match = await passage();
            if (match)
                return match;
        }
    }
    let states = suppressHistory
        ? []
        : engine
            .listStates({ ...read, limit: semantic ? 64 : 32, includeEvidence: useMind })
            .filter((state) => !excludedKeys.has(state.key));
    let semanticSelection = null;
    let historicalKey;
    let nomination;
    let denseStates;
    let passageAttempted = false;
    const factLookup = chinese && !suppressHistory && factualQuestion(read.text);
    if (factLookup && revision === engine.revision()) {
        const corrected = currentCorrection(engine, live ? { ...read, at: Date.now() } : read, states, excludedKeys);
        if (corrected)
            return early(corrected);
    }
    // A fact lookup over a collection should spend its embedding budget on the
    // attributable originals. Resolve a known state or conflict locally first.
    if (factLookup &&
        semantic?.observationSearch !== false &&
        !excludedKeys.size &&
        (mind || semantic) &&
        revision === engine.revision()) {
        const anchoredState = states.some((s) => s.kind !== 'episode' && (s.lexicalScore ?? 0) >= 0.6);
        const sources = anchoredState ? [] : engine.listObservations(read, 'passage');
        if (sources.length >= 12 || sources.some((s) => s.dialogue)) {
            const local = engine.recall(read);
            if (local.grounding === 'direct' ||
                local.reason === 'current_instruction' ||
                local.reason === 'conflicting_evidence')
                return early(local);
            passageAttempted = true;
            const match = await passage();
            if (match)
                return match;
        }
    }
    if (semantic && !suppressHistory && states.length) {
        const { rankStates, mergeCandidates, pickSemantic } = await import('./semantic.js');
        const ranked = await rankStates({
            states,
            text: read.text,
            config: semantic,
            signal,
            cacheScope: {
                engine,
                role: read.role,
                subject: read.subject,
                audience: read.audience,
                revision,
            },
        });
        if (ranked) {
            denseStates = ranked;
            semanticSelection = pickSemantic(ranked, semantic);
            if (chinese)
                nomination = chineseNomination(read.text, states, ranked, semantic);
            const [top, second] = ranked;
            if (semantic.recallOnRequest === true &&
                asksAboutHistory(read.text) &&
                top &&
                top.score >= (semantic.evidenceMinScore ?? 0.5) &&
                (!second || top.score - second.score > 0.01)) {
                historicalKey = top.key;
            }
            states = mergeCandidates(states, ranked, 32);
        }
    }
    // Embedding may yield while another connection processes a forget. Do not
    // forward any part of that earlier snapshot to a second provider.
    if (revision !== engine.revision()) {
        states = [];
        recent = [];
        semanticSelection = null;
        historicalKey = undefined;
        nomination = undefined;
    }
    states = states.slice(0, 32);
    if (useMind && revision === engine.revision()) {
        const { activeRecall } = await import('./active-recall.js');
        const active = await activeRecall({
            engine,
            read,
            llm,
            provider,
            model,
            sessionId,
            signal,
            recent,
            states,
            denseStates,
            semantic,
            excludedKeys,
            live,
            revision,
            allowFact: !isConversationStatement(read.text) || wantsSource(read.text),
            scene: !factualQuestion(read.text),
        });
        signal?.throwIfAborted();
        if (revision !== engine.revision())
            return early(skipped);
        if (active) {
            if (active.action === 'adapt' && externalAction(active.value ?? '')) {
                return early({ ...skipped, action: 'clarify', reason: 'confirm_external_action' });
            }
            return early(active);
        }
    }
    let plan = reasoner && llm && provider && model && (!useMind || !wantsSource(read.text))
        ? await planTurn({ llm, provider, model, sessionId, signal, text: read.text, states, recent })
        : null;
    signal?.throwIfAborted();
    if (revision !== engine.revision()) {
        // An old intention or similarity score might mention a just-erased value.
        if (plan)
            plan = { ...plan, intent: '' };
        semanticSelection = null;
        historicalKey = undefined;
        nomination = undefined;
    }
    const query = live ? { ...read, at: Date.now() } : read;
    const selection = suppressHistory
        ? { keys: [], use: 'skip' }
        : plan
            ? { keys: plan.keys, use: plan.use }
            : undefined;
    let result = engine.recall({ ...query, selection });
    // A unique anchored attribute or an in-scene trigger remains independently
    // grounded if a small model abstains (or guesses an unrelated key).
    const local = chinese && !suppressHistory ? (selection ? engine.recall(query) : result) : null;
    if (local?.grounding === 'direct' && (local.key == null || !excludedKeys.has(local.key)))
        result = local;
    if (chinese &&
        !suppressHistory &&
        result.grounding !== 'direct' &&
        nomination &&
        !excludedKeys.has(nomination.key) &&
        (!plan?.keys?.length || plan.use === 'skip') &&
        result.reason !== 'current_instruction') {
        const match = engine.recall({
            ...query,
            selection: { keys: [nomination.key], source: 'semantic' },
        });
        if (nomination.action === 'adapt' && match.action === 'adapt') {
            result = { ...match, grounding: 'matched_scene' };
        }
        else if (nomination.action === 'evidence' &&
            match.action === 'explicit' &&
            match.evidence.length) {
            historicalKey = nomination.key;
            // The evidence path below labels a source as tentative and carries no
            // claimed answer. A provisional lexical hit should compete here too.
            result = engine.recall({ ...query, selection: { keys: [], use: 'skip' } });
        }
    }
    if (!chinese && !selection && result.action === 'skip' && semanticSelection) {
        result = engine.recall({ ...query, selection: { ...semanticSelection, source: 'semantic' } });
    }
    if (result.action === 'skip' && historicalKey && !excludedKeys.has(historicalKey)) {
        const supported = engine.recall({
            ...query,
            selection: { keys: [historicalKey], source: 'semantic' },
        });
        if (supported.evidence?.length && supported.action === 'explicit') {
            result = {
                ...supported,
                action: 'explicit',
                value: null,
                items: undefined,
                tentative: true,
                reason: 'tentative_historical_evidence',
                guidance: 'A possible prior episode for this direct history question. Verify that the quote actually answers it; otherwise say you do not know.',
            };
        }
    }
    if (result.key != null && excludedKeys.has(result.key))
        result = engine.recall({ ...query, selection: { keys: [], use: 'skip' } });
    if (!passageAttempted &&
        semantic &&
        semantic.observationSearch !== false &&
        !suppressHistory &&
        revision === engine.revision() &&
        wantsSource(query.text) &&
        result.reason !== 'current_instruction' &&
        result.reason !== 'conflicting_evidence' &&
        result.action !== 'adapt' &&
        !result.grounding &&
        !(plan?.keys?.length &&
            plan.use !== 'skip' &&
            result.action === 'explicit' &&
            !result.tentative)) {
        const observation = await sourceForRequest(engine, query, semantic, signal, excludedKeys, live);
        if (revision !== engine.revision()) {
            result = engine.recall({ ...query, selection: { keys: [], use: 'skip' } });
            if (plan)
                plan = { ...plan, intent: '' };
        }
        else if (observation)
            result = observation;
    }
    if (chinese &&
        (result.items ?? [result]).some((item) => item.action === 'adapt' && externalAction(item.value ?? ''))) {
        const skipped = engine.recall({ ...query, selection: { keys: [], use: 'skip' } });
        result = externalAction(read.text)
            ? skipped
            : { ...skipped, action: 'clarify', reason: 'confirm_external_action' };
    }
    // Lexical fallback can find the correct object yet return its name for a
    // question about the object's director, price or other unrelated attribute.
    if (factLookup &&
        result.action === 'explicit' &&
        !result.tentative &&
        compoundField(query.text, result.key ?? '') === 'other')
        result = skipped;
    return { result, plan, states };
}
