import { asksAboutHistory, compoundField, declinesHistory, externalAction, taskStyleOverride, wantsSource, } from './turn-intent.js';
import { chineseNomination, currentCorrection, sourceForRequest } from './chinese-nomination.js';
import { currentTopic, needsCurrentTopic } from './current-topic.js';
import { planTurn } from './reasoner.js';
import { extractFacts, isConversationStatement } from '../memory/engine.js';
import { offScene, reasoningTask } from '../language/chinese.js';
import { schedulePeriod } from '../language/chinese-factual-evidence.js';
import { attributeSeries, namedSeries } from './evidence-pair.js';
import { fitsWholeSources, isChineseTurn } from '../answer/presentation.js';
import { parseBoundaries, sensitiveBoundaryInput } from '../language/boundaries.js';
import { completePassages, followSubject, factualQuestion, passageCollection, rankPassages, } from './passage-recall.js';
import { personalRecord } from '../language/personal-record.js';
import { isSceneReport } from '../language/cue-agreement.js';
import { attributedEvidence, differentOwner, foreignProfileQuestion, } from '../language/attributed-claims.js';
import { chineseDialogueRecall, recentSpeechEvidence, speechReference, } from '../language/dialogue.js';
import { quotedDialogueSource, safeSource } from '../memory/extraction.js';
import { conditionalRecord } from '../language/conditional-record.js';
import { conditionalLookup, matchingProcedure } from './conditional-recall.js';
import { asksGroupShare } from '../language/group-share.js';
import { requiresPlan } from '../language/derived-answer.js';
import { asksEndTime, asksStartTime } from '../language/duration-plan.js';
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
// A recorded outcome or a pair of times can close a diary entry. A
// bare 了 can instead announce that something is about to happen.
const measured = /(?:(?<![为不得])了|(?<!超)过|是|一共|重|售价|单价|实付|用时|耗时)[零一二两三四五六七八九十百千万\d]+(?:分钟|小时|(?:千|毫|公)?[元斤克升米]|[张件个只回条次页份袋盒支箱本卷枚瓶双批桶首])\p{Script=Han}{0,4}(?=[，,。.])/u;
const interval = /[零一二两三四五六七八九十\d]点.{1,24}[零一二两三四五六七八九十\d]点[\p{Script=Han}\d]{0,9}[。.]$/u;
// A first-person narrative can also announce an active situation. Require a
// past event and a measured detail before omitting a selector request.
function completedEvent(text, recorded) {
    return ((recorded ||
        /昨[天早晚]|前天|那[天次晚趟回]|当时|上(?:个?周|月)|已经|[买付领收借用租拿选挑带分花交坐去试做包走到还下给对完过看待装减写]了|核对过|用掉|收到|拿到|收工时|上岸时/u.test(text)) &&
        /[一二三四五六七八九十两\d]/u.test(text) &&
        !/现在|目前|正在|眼下|轮到|刚|准备|打算|还[有得要]|就要|我[得想要快能该]|需要|应该|怎么|谁|能不能|安排|开始|希望|计划|下[次周]|明天|之后|以后/u.test(text));
}
// A question can omit its question mark. Only take the inexpensive path
// for a complete observation, never an instruction, correction or follow-up.
function standaloneEntry(text) {
    // A leading visit can date a complete receipt. Later references to
    // 上次 still need context, as do additional sentences and instructions.
    if (!/^[^。.!！;；]{8,}[。.]$/u.test(text))
        return false;
    const previous = /^上[次回](?:我(?:们)?)?[在从到去来]/u.test(text);
    // An undated shift such as “我从九点到十一点值班” is still a live
    // situation. In that case require distinct clauses for the two events.
    const last = text.slice(1 + Math.max(text.lastIndexOf('，'), text.lastIndexOf(',')));
    const recorded = measured.test(last) || (interval.test(text) && (previous || !interval.test(last)));
    const visit = previous && recorded;
    const receipt = recorded ||
        (measured.test(text) &&
            /[零一二两三四五六七八九十百千万\d](?:分钟|[元克斤米升个只])[。.]$/u.test(last));
    return (/[有是在了周年月日时分点一二三四五六七八九十两\d]/u.test(text) &&
        !/[你您请哪啥几吗呢吧问]|继续|接着|接下来|补充|上[次回]|之前|刚才|照旧|按原|沿用|回到|老规矩|提过|说过|还是|再[说讲聊看]|一遍|能[否发把]|好不好|行不行/u.test(visit ? text.slice(2) : text) &&
        !/约定|提醒|建议|帮忙|更正|改[为到成]|错了|取消|作废|收回|撤[销回]|不[是对再用算]|不清楚|不知道|别再/u.test(text) &&
        !/同款|同样|一样|相同|算上|[一合并再].{0,5}算|照着|接上|一起[看比]|也来/u.test(text) &&
        ((!visit && !isSceneReport(text)) || completedEvent(text, receipt)) &&
        !quotedDialogueSource(text) &&
        safeSource(text));
}
// Same turn-level selector for the plugin and replay/evaluation. A replay
// supplies its historical cutoff; a live request rechecks at admission time.
export async function selectMemory({ engine, read, llm, provider, model, sessionId, signal, timeoutMs, recent = [], reasoner = true, mind = reasoner, evidenceSelector, privateArchive = false, semantic, excludedKeys = new Set(), suppressHistory = false, live = false, }) {
    signal?.throwIfAborted();
    // Keep the authorized audience and subject together across async reads.
    read = { ...read, audience: read.audience?.slice() };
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
    if (read.instruction == null && taskStyleOverride(read.text))
        return early({ ...skipped, reason: 'current_instruction' });
    suppressHistory ||= declinesHistory(read.text);
    const revision = engine.revision();
    const chinese = isChineseTurn(read.text);
    const passageRequest = () => ({
        engine,
        read,
        semantic,
        signal,
        excludedKeys,
        live,
        revision,
        expand: privateArchive && mine && ownerOnly && !recent.length && !excludedKeys.size,
    });
    const passage = async (ranking) => {
        const passages = await ranking;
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
    const { text } = read;
    const mine = read.speaker === read.subject;
    const ownerOnly = read.audience?.length === 1 && read.audience[0] === read.subject;
    const readable = chinese &&
        !suppressHistory &&
        (mind || semantic) &&
        !excludedKeys.size &&
        semantic?.observationSearch !== false;
    const search = readable && !externalAction(text);
    const canLink = search &&
        privateArchive &&
        mine &&
        ownerOnly &&
        !recent.length &&
        !semantic?.rerank &&
        semantic?.evidenceMinScore == null;
    const observationsAtRead = () => engine.listObservations(live ? { ...read, at: Date.now() } : read);
    const unchanged = (rows) => {
        if (revision !== engine.revision())
            return false;
        if (!live)
            return true;
        const now = { ...read, at: Date.now() };
        if (engine.boundaryDecision(now))
            return false;
        const visible = engine.listObservations(now);
        return (visible.length === rows.length &&
            visible.every((r, i) => r.id === rows[i].id && r.at === rows[i].at && r.value === rows[i].value));
    };
    const whole = (chain, intent, reason = 'mind_evidence') => {
        if (!chain || !fitsWholeSources(chain.evidence.map((r) => r.value)))
            return early(skipped);
        const now = live ? { ...read, at: Date.now() } : read;
        const archive = engine.completeLookupSources(now, canLink && evidenceSelector === 'adaptive' && !reasoner && llm
            ? { ...chain, reading: chain.evidence }
            : chain);
        if (!archive ||
            engine.boundaryDecision(now) ||
            revision !== engine.revision() ||
            !chain.evidence.every((e) => archive.some((r) => r.id === e.id && r.at === e.at && r.value === e.value)))
            return early(skipped);
        const decision = dialogueDecision(chain.evidence);
        return early({
            ...decision,
            reason,
            intent,
            evidence: decision.evidence.map((e) => ({ ...e, sourceForm: 'whole' })),
        });
    };
    // Let a second retrieval path fill a gap, never undo a refusal, a
    // verified computation or a scoped source selection.
    const enrich = async (draft) => {
        if (!canLink ||
            !llm ||
            reasoner ||
            evidenceSelector !== 'adaptive' ||
            !semantic ||
            (draft &&
                (draft.action !== 'explicit' ||
                    (draft.rateChecked && !/几点/u.test(text)) ||
                    !draft.tentative ||
                    draft.evidence.length > 4 ||
                    draft.evidence.some((e) => e.excerpt && e.excerpt !== e.text))))
            return;
        const rows = observationsAtRead();
        if (rows.length <= 63)
            return;
        const { completeReading, archiveNeighbours } = await import('./linked-neighbours.js');
        const current = () => unchanged(rows);
        if (!current())
            return early(skipped);
        let match = draft && (await completeReading(text, rows, draft.evidence, semantic, current, signal));
        if (match !== null && current()) {
            const base = match ? dialogueDecision(match.evidence).evidence : (draft?.evidence ?? []);
            const joined = await archiveNeighbours(text, rows, base, semantic, current, signal);
            if (joined !== undefined)
                match = joined;
        }
        if (!current())
            return early(skipped);
        if (match !== undefined)
            return whole(match, match?.intent ?? '');
    };
    const conflict = () => early({ ...skipped, action: 'clarify', reason: 'conflicting_evidence' });
    if (chinese && !suppressHistory && needsCurrentTopic(text)) {
        const topic = currentTopic(read.text, engine.listObservations(read));
        if (topic) {
            if (!topic.hasEvidence)
                return early(skipped);
            if (topic.initialAnswer && search && mine && ownerOnly)
                return early(dialogueDecision([topic.initialAnswer]));
            read = { ...read, conversationStart: topic.start };
            // In-process recent strings have no source timestamps. The persisted
            // post-change rows supply the context in this branch, including on restart.
            recent = [];
        }
    }
    // Procedures, linked facts and direct quotes share a synchronous read.
    // The passage view and post-await visibility checks stay independent.
    // “发给了谁” asks who received a completed delivery. Only permit a
    // verified private answer. Never authorize a send or widen general search.
    if (readable &&
        !search &&
        mine &&
        ownerOnly &&
        /^我把[\p{Script=Han}]{2,15}发给(?:了谁|谁了)[？?]?$/u.test(text) &&
        !externalAction(text.slice(0, text.lastIndexOf('发给')))) {
        const proof = linkedRecall(engine, live ? { ...read, at: Date.now() } : read);
        return early(proof && typeof proof !== 'string' && engine.revision() === revision
            ? { ...dialogueDecision(proof.evidence), reason: 'linked_recall' }
            : skipped);
    }
    const lookup = search && mine && conditionalLookup(text);
    const factual = search && factualQuestion(text, Boolean(semantic));
    const linkQuestion = search &&
        mine &&
        (reminderLookup(text) ||
            joinedLookup(text) ||
            (linkedQuestion(text) && (semantic ? factual : factualQuestion(text, true))));
    const quoted = factual ||
        (search && /^(?:请)?(?:介绍|描述)(?:一下)?[\p{Script=Han}]{2,8}[？?。]?$/u.test(text));
    let initial;
    if (lookup || linkQuestion || quoted) {
        // Keep a fixed-time decision tied to its original scope across dialogue lookup.
        const fixed = !live && !llm && !read.selection;
        if (fixed && semantic)
            read = {
                ...read,
                audience: [...read.audience],
                conversationStart: read.conversationStart && { ...read.conversationStart },
            };
        const query = live ? { ...read, at: Date.now() } : read;
        let originals;
        const sources = () => (originals ??= engine.listObservations(query));
        if (linkQuestion && /时间|日期|时刻/u.test(text) && withdrawnSchedule(text, sources()))
            return early(skipped);
        const local = engine.recall(query);
        if (fixed)
            initial = local;
        const mayFollow = canLink &&
            factual &&
            !reasoner &&
            !lookup &&
            !speechReference(text) &&
            local.action !== 'adapt' &&
            ['no_usable_evidence', 'ambiguous_topic', 'supported_memory', 'recent_episode'].includes(local.reason);
        const wholeChain = async (chain, intent) => {
            const initial = whole(chain, intent);
            return (await enrich(initial.result)) ?? initial;
        };
        // Preserve a verified local chain before asking the adaptive selector
        // to reconstruct it from a narrower set of independently ranked passages.
        const canFollow = mayFollow &&
            semantic &&
            local.grounding !== 'direct' &&
            (evidenceSelector === false || evidenceSelector === 'adaptive');
        const follow = async (observations, needEnd = false) => {
            const { linkedNeighbours, semanticReading } = await import('./linked-neighbours.js');
            // Expiry and scheduled corrections can change visibility without a write.
            const current = () => unchanged(observations);
            if (!current())
                return early(skipped);
            if (!needEnd &&
                evidenceSelector === 'adaptive' &&
                llm &&
                !individualCostQuestion(text) &&
                !differentOwner(text, observations) &&
                !foreignProfileQuestion(text, observations)) {
                const match = await semanticReading(text, observations, semantic, current, signal);
                if (!current())
                    return early(skipped);
                if (match !== undefined)
                    return whole(match, '', 'archive_candidates');
            }
            const chain = await linkedNeighbours(text, observations, semantic, signal, current);
            if (!current())
                return early(skipped);
            if (chain && needEnd) {
                const lines = chain.evidence.map((r) => r.value);
                if (lines.filter((s) => /[零一二两三四五六七八九十\d]点|\d[:：]\d\d/u.test(s)).length !== 1 ||
                    !lines.some((s) => /分钟|小时|刻钟/u.test(s)))
                    return early(skipped);
            }
            if (chain !== undefined)
                return wholeChain(chain, chain?.intent ?? '');
        };
        if (mayFollow && /[，,、和与及]/u.test(text)) {
            const chain = attributeSeries(text, sources());
            if (chain !== undefined)
                return wholeChain(chain, '按时间逐项核对。后一次只覆盖改过的项目，沿用的项目须从前文找出具体值。缺少依据就说明。');
        }
        // Keep the complete named series as tentative evidence, never a
        // locally certified answer. Check even older hidden mentions of the name.
        const series = () => {
            if (!canLink ||
                reasoner ||
                lookup ||
                local.grounding === 'direct' ||
                local.action === 'adapt' ||
                (!['no_usable_evidence', 'ambiguous_topic', 'supported_memory'].includes(local.reason) &&
                    local.kind !== 'episode') ||
                ['current_instruction', 'conflicting_evidence', 'confirm_external_action'].includes(local.reason) ||
                sources().length <= 12 ||
                speechReference(text))
                return;
            const match = namedSeries(text, sources());
            if (!match)
                return;
            const { anchors, evidence, includeSince } = match;
            if (!fitsWholeSources(evidence.map((r) => r.value)) ||
                !engine.completeLookupSources(query, { anchors, includeSince }) ||
                revision !== engine.revision())
                return early(skipped);
            return early({
                ...dialogueDecision(evidence),
                ...(evidence.length === 2 && {
                    intent: '按原话核对每周日期和停课日是否计入课次。只答最终日期，条件不足就说不知道。',
                }),
                reason: 'mind_evidence',
                rateChecked: /几[年月日号]|哪一?[年月日天]|日期/u.test(text),
            });
        };
        if (lookup || linkQuestion) {
            // One endpoint of an interval is not evidence for the other endpoint.
            const needPlan = linkQuestion &&
                (requiresPlan(query.text, local.evidence.map((e) => e.text)) ||
                    (asksEndTime(query.text) &&
                        !local.evidence.some((e) => /结束|下课|散场/u.test(e.text))) ||
                    (asksStartTime(query.text) &&
                        !local.evidence.some((e) => /开始|开课|开场|开演/u.test(e.text))));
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
                const linked = linkedRecall(engine, query, undefined, (rows) => {
                    originals = rows;
                });
                if (linked === 'unavailable' || revision !== engine.revision())
                    return early(skipped);
                if (linked === 'conflict')
                    return conflict();
                if (linked &&
                    (!directName ||
                        (linked.answer === local.value &&
                            linked.evidence.length === 1 &&
                            linked.evidence[0].id === local.evidence[0].id)))
                    return early({ ...dialogueDecision(linked.evidence), reason: 'linked_recall' });
            }
            // Free-form questions can describe a revised start and duration
            // without matching a fixed calculation. Never fall back to one time.
            if (needPlan && asksEndTime(text) && !requiresPlan(text)) {
                const bundle = series();
                if (bundle)
                    return bundle;
            }
            if (needPlan &&
                canFollow &&
                ((reasoningTask(text) === 'duration' && /扣除|不计|减去/u.test(text)) ||
                    (asksEndTime(text) && sources().length > 63))) {
                const complete = await follow(sources(), asksEndTime(text));
                if (complete)
                    return complete;
            }
            // A failed multi-record calculation must not fall through to a
            // single receipt, window or old question in semantic recall.
            if (needPlan ||
                (originals &&
                    /人数|(?:多少|几)个?人/u.test(text) &&
                    asksGroupShare(text, originals.map((r) => r.value))))
                return early(skipped);
            if (lookup &&
                ((local.action === 'skip' && local.reason === 'no_usable_evidence') ||
                    local.kind === 'episode')) {
                const matched = matchingProcedure(lookup, sources());
                if (matched === 'conflict')
                    return conflict();
                if (matched && revision === engine.revision())
                    return early({ ...dialogueDecision([matched]), reason: 'procedure_recall' });
            }
        }
        if (quoted &&
            !['current_instruction', 'conflicting_evidence', 'confirm_external_action'].includes(local.reason) &&
            local.action !== 'adapt') {
            const observations = sources();
            if (revision !== engine.revision())
                return early(skipped);
            if (local.grounding !== 'direct' && individualCostQuestion(text)) {
                const archive = engine.completeLookupSources(query);
                if (archive && revision === engine.revision() && aggregateOnly(read.text, archive))
                    return early({ ...skipped, reason: 'aggregate_only' });
            }
            if (mine &&
                ownerOnly &&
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
                ownerOnly &&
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
            if (mine &&
                ownerOnly &&
                (local.action === 'skip' ||
                    local.reason === 'ambiguous_topic' ||
                    local.kind === 'episode' ||
                    (local.reason === 'supported_memory' && local.grounding !== 'direct'))) {
                const schedule = schedulePeriod(read.text, observations);
                if (schedule === 'conflict')
                    return conflict();
                if (schedule && revision === engine.revision())
                    return early({ ...dialogueDecision([schedule]), reason: 'schedule_recall' });
            }
            const bundle = series();
            if (bundle)
                return (await enrich(bundle.result)) ?? bundle;
            const selected = attributedEvidence(read.text, observations);
            if (selected[0]?.withdrawn)
                return conflict();
            // In a collection, a name shared with the question identifies a topic,
            // not necessarily its requested predicate. Let the sources compete
            // unless this is a description request or the relation itself matched.
            const topicOnly = selected.length === 1 && selected[0].rank === 1;
            if ((!selected.length || topicOnly) && foreignProfileQuestion(read.text, observations))
                return early(skipped);
            const describe = /^(?:请)?(?:介绍|描述)(?:一下)?/u.test(read.text);
            if (selected.length &&
                !(topicOnly &&
                    (semantic || (privateArchive && reasoningTask(text))) &&
                    observations.length >= 12 &&
                    !describe))
                return early({
                    ...dialogueDecision(selected.map(({ row }) => row)),
                    reason: 'attributed_recall',
                });
            if (mayFollow &&
                !selected.length &&
                local.grounding !== 'direct' &&
                evidenceSelector === 'adaptive' &&
                semantic?.minScore == null &&
                semantic?.passageCandidates == null &&
                observations.length >= 3) {
                const { identifierReading, pairedReading } = await import('./linked-neighbours.js');
                let match = /[A-Z]-?\d/u.test(text) || observations.some((r) => /[A-Z]-?\d.*[A-Z]-?\d/u.test(r.value))
                    ? identifierReading(text, observations)
                    : undefined;
                if (match === undefined)
                    match = pairedReading(text, observations);
                if (match !== undefined)
                    return whole(match, '', 'archive_candidates');
            }
            // A compound question can depend on an update that never repeats
            // the topic. Explicit fields, procedures and conflicts take priority.
            if (canFollow && !selected.length && observations.length > 12) {
                const complete = await follow(observations);
                if (complete)
                    return complete;
            }
            const directSource = local.grounding === 'direct' && local.evidence?.length === 1
                ? local.evidence[0].id
                : undefined;
            if (local.grounding !== 'direct' || directSource) {
                const dialogue = chineseDialogueRecall(read.text, observations, directSource);
                if (typeof dialogue === 'string')
                    return conflict();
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
        // Resolve this first-person question only against the owner's scoped
        // location field. Do not turn a verb in another person's story into a cue.
        if (mine &&
            ownerOnly &&
            grounded.reason === 'no_usable_evidence' &&
            !excludedKeys.has('location') &&
            /^我(?:现在|目前)?住在?哪(?:儿|里|个城市)[？?]?$/u.test(read.text.trim())) {
            const home = engine.recall({ ...read, text: '我的所在地是哪里？' });
            if (home.grounding === 'direct' && home.key === 'location' && home.action === 'explicit')
                return early(home);
        }
        if (grounded.action === 'adapt' &&
            grounded.grounding === 'direct' &&
            (grounded.key == null || !excludedKeys.has(grounded.key)) &&
            externalAction(grounded.value ?? ''))
            return early({ ...skipped, action: 'clarify', reason: 'confirm_external_action' });
        // A direct field can name the subject without answering a second clause.
        if (grounded.grounding === 'direct' &&
            grounded.action === 'explicit' &&
            grounded.reason === 'supported_memory' &&
            grounded.items?.length === 1 &&
            grounded.evidence.length === 1 &&
            grounded.evidence[0].kind === 'fact' &&
            canLink &&
            !reasoner &&
            grounded.key) {
            const chain = followSubject(text, grounded.key, grounded.evidence[0], observationsAtRead);
            if (chain && revision === engine.revision())
                return early(dialogueDecision(chain));
        }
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
            const match = await passage(rankPassages(passageRequest()));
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
    const factLookup = chinese && !suppressHistory && (search && !semantic ? factual : factualQuestion(text));
    const allowFact = useMind && (!isConversationStatement(read.text) || wantsSource(read.text));
    const scene = !factualQuestion(read.text);
    // With no conversation to continue or agreement to apply, a standalone
    // observation needs no selector. Admission and the host reply still run.
    if (useMind &&
        !reasoner &&
        privateArchive &&
        mine &&
        ownerOnly &&
        !recent.length &&
        !excludedKeys.size &&
        !allowFact &&
        scene &&
        !factual &&
        standaloneEntry(text) &&
        states.every((s) => s.mode === 'explicit' &&
            (s.kind === 'episode' || (s.kind === 'fact' && s.lexicalScore === 0))))
        return early({ ...skipped, reason: 'no_factual_request' });
    let fallback;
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
        const review = async (draft) => {
            if (evidenceSelector !== 'adaptive' ||
                !allowFact ||
                !privateArchive ||
                !mine ||
                !ownerOnly ||
                recent.length ||
                draft.reason === 'dialogue_excerpt')
                return early(draft);
            const extra = await enrich(draft);
            if (extra)
                return extra;
            const { reviewReading } = await import('./active-recall.js');
            const result = await reviewReading(draft, {
                engine,
                read,
                semantic: canLink ? semantic : undefined,
                revision,
                live,
                llm,
                provider,
                model,
                sessionId,
                signal,
                timeoutMs,
            });
            signal?.throwIfAborted();
            return early(revision === engine.revision() ? (result ?? skipped) : skipped);
        };
        // A long archive may return ranked passages before the online selector.
        // Try the same private evidence checks first, after explicit corrections.
        if (allowFact &&
            !scene &&
            !recent.length &&
            (reasoningTask(read.text) || (canLink && /几月几[日号]|百分之几|几步/u.test(text))) &&
            mine &&
            ownerOnly &&
            !states.some((s) => s.mode === 'adapt')) {
            const { archiveReading } = await import('./active-recall.js');
            signal?.throwIfAborted();
            if (revision !== engine.revision())
                return early(skipped);
            const candidate = await archiveReading({ engine, read, live, signal, revision, semantic }, privateArchive);
            if (revision !== engine.revision())
                return early(skipped);
            if (candidate?.direct)
                return review(candidate.resolve() ?? skipped);
            fallback = candidate?.resolve;
        }
        const rank = !anchoredState && passageCollection(passageRequest());
        if (rank) {
            const local = initial && revision === engine.revision() ? initial : engine.recall(read);
            if (local.grounding === 'direct' ||
                local.reason === 'current_instruction' ||
                local.reason === 'conflicting_evidence')
                return early(local);
            passageAttempted = true;
            const match = await passage(rank());
            if (match)
                return review(match.result);
        }
        if (!anchoredState &&
            allowFact &&
            !scene &&
            !lookup &&
            !speechReference(text) &&
            !fallback &&
            !states.some((s) => s.mode === 'adapt')) {
            const alternate = await enrich();
            if (alternate)
                return alternate;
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
            evidenceSelector,
            llm,
            provider,
            model,
            sessionId,
            signal,
            timeoutMs,
            recent,
            states,
            denseStates,
            semantic,
            excludedKeys,
            live,
            revision,
            allowFact,
            scene,
            fallback,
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
        ? await planTurn({
            llm,
            provider,
            model,
            sessionId,
            signal,
            timeoutMs,
            text: read.text,
            states,
            recent,
        })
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
    let result = initial && !semantic && !selection && !passageAttempted && revision === engine.revision()
        ? initial
        : engine.recall({ ...query, selection });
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
    if (canLink &&
        result.evidence.length === 1 &&
        !passageAttempted &&
        !reasoningTask(text) &&
        factLookup &&
        text.length <= 120 &&
        !/逐字|原话|原文|引用/u.test(text) &&
        revision === engine.revision()) {
        const [proof] = result.evidence;
        if (result.reason === 'recent_episode' &&
            useMind &&
            !reasoner &&
            result.kind === 'episode' &&
            result.action === 'explicit') {
            const chain = followSubject(text, null, proof, observationsAtRead);
            if (chain && revision === engine.revision())
                return early(dialogueDecision(chain));
        }
        else if (result.reason === 'tentative_historical_evidence') {
            const visible = observationsAtRead();
            const anchor = visible.find((r) => r.id === proof.id && r.value === proof.text);
            if (anchor) {
                const extra = completePassages(text, [anchor.value], visible);
                if (extra.length && revision === engine.revision())
                    return early(dialogueDecision([anchor, ...extra]));
            }
        }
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
