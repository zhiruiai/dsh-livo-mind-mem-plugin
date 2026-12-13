import { contentWords } from '../language/chinese.js';
import { parseBoundaries, sensitiveBoundaryInput } from '../language/boundaries.js';
import { chineseSpeakerTurn } from '../language/dialogue.js';
import { rankStates } from './semantic.js';
import { locateDialogueHistory } from './dialogue-history.js';
import { dialogueFocus, overviewCoverage } from './dialogue-focus.js';
import { groundedFollowup } from './dialogue-followup.js';
import { dialoguePerspective, locatesAction, intendedSpeaker, matchingParticipant, addressedParticipant, statesIntention, speechInterpretation, missingDialogueReferent, } from './dialogue-perspective.js';
import { mismatchedDialogueSubject, relativeClockReply, sameClockEvent, } from '../language/dialogue-subject.js';
const changes = /撤回|作废|收回|取消|说错|更正|改为|改成|不再/u;
// An event cancellation is itself a report. Only this unambiguous predicate
// is exempt from the check for revoked or revised statements.
const cancelledEvent = /(?:航班|班车|演出|赛事|活动|会议|聚会|课程|比赛|行程|预约)(?:[已又都被]|已经|临时|刚刚)*取消了/gu;
const interpersonal = /[我你您咱]|[吗呢吧啊呀嘛啦哦][，,。.!！?？\s]|^[^，,。.!！?？]{1,3}[。.!！?？]/u;
const questionForm = /[谁哪几]|什么|多少|怎么|为何|是不是|([\p{Script=Han}])不\1/u;
const rhetorical = /哪能|怎么(?:会|能)|难道|岂不是|不就.{1,12}(?:吗|行了)/u;
const assent = /^(?:[嗯哦好][，,。！!]?\s*)?(?:我(?:看|觉得)?也?)?(?:可以|行|好|同意|没问题|就这么办|就这样)(?:啊|呀|吧|的)?[。！!.]?$/u;
const proposalStart = /^(?:(?:那|我(?:们)?(?:想|建议|觉得|看)?|还是|不如|要不|就|先|可以|干脆|最好))+$/u;
// In a negotiation an accepted counter-proposal supersedes the first
// suggestion. Trace the same object and action across adjacent proposals;
// an affirmative alone cannot identify either.
function acceptedProposal(query, bodies, i) {
    if (i !== bodies.length - 1 ||
        !/最后|最终|后来|决定|确定|敲定|商定|约定/u.test(query) ||
        !assent.test(bodies[i]))
        return false;
    const object = /(?:把|将)(?:新买的|新的|那(?:个|件|台)|这(?:个|件|台))?([\p{Script=Han}]{2,12}?)([放摆挂移搬送交装排约定换选])(?:在|到|给|为|成|哪|几|什)/u.exec(query);
    if (!object)
        return false;
    const [, topic, action] = object;
    // At most two intervening proposals. Each must preserve the action,
    // either repeating the named object or eliding it at the start of a clause.
    for (let j = i - 1; j >= Math.max(0, i - 3); j--) {
        const clause = bodies[j].split(/[，,。.!！?？]/u).find((part) => part.includes(action));
        if (!clause)
            return false;
        const before = clause.slice(0, clause.indexOf(action));
        if (clause.includes(topic))
            return true;
        if (bodies[j].includes(topic) &&
            (!before ||
                proposalStart.test(before) ||
                /^(?:买|送|搬|拿|取)(?:来|回|到)(?:了|后)?就$/u.test(before)))
            return true;
        if (before && !proposalStart.test(before))
            return false;
    }
    return false;
}
const assertion = (body) => body.split(/[？?]/u).some((sentence, i, pieces) => i === pieces.length - 1
    ? sentence.trim().length > 1 &&
        !/吗[。！!]?$/u.test(sentence.trim()) &&
        !(/呢[。！!]?$/u.test(sentence.trim()) &&
            questionForm.test(sentence) &&
            !/[我咱]/u.test(sentence))
    : /[^。.!！]{2,}[。.!！]/u.test(sentence) ||
        sentence
            .split(/[，,；;]/u)
            .slice(0, -1)
            .some((clause) => /(?:我|我们|咱们)(?:[\p{Script=Han}]{0,3})(?:没|已|刚|是|在|得|要|会|想|有)|已经|原来|(?:都|一直|从来)(?:没有|没|是|在|会)|[\p{Script=Han}]{2,}(?:是|有)[\p{Script=Han}]{2,}/u.test(clause) && !/怎么|为什么|哪|什么|是否|[吗呢]/u.test(clause)));
/** Find one pair of turns within a single authorized, temporally compact
 * dialogue. A question may provide the antecedent to its neighbour. Both
 * remain verbatim, attributed evidence for the reader, never a profile fact. */
export async function dialogueWindow({ query, observations, semantic, signal, }) {
    const text = query.text;
    observations = locateDialogueHistory(text, observations);
    if (observations.length < 2 ||
        observations.length > 12 ||
        /(?:我的|我(?:自己|平时|喜欢|偏好|住|叫|是)|你(?:的|觉得|认为)|同意|许可|授权)/u.test(text))
        return [];
    const rows = [...observations].reverse();
    if (rows.at(-1).at - rows[0].at > 120_000)
        return [];
    const turns = [];
    for (const [index, row] of rows.entries()) {
        const turn = chineseSpeakerTurn(row.value, true);
        if (!turn ||
            changes.test(row.value.replace(cancelledEvent, '').replace(/收回(?:成本|货款|投资|资金)/gu, '')) ||
            sensitiveBoundaryInput(row.value) ||
            parseBoundaries(row.value).length ||
            (index > 0 && row.at <= rows[index - 1].at))
            return [];
        turns.push({ ...turn, row });
    }
    const speakers = [...new Set(turns.map((t) => t.speaker))];
    if (speakers.length !== 2)
        return [];
    const bodies = turns.map((t) => t.body);
    if (missingDialogueReferent(text, speakers, bodies))
        return [];
    const recent = Math.min(query.at, query.asOf ?? query.at) - rows.at(-1).at <= 30 * 60_000;
    const followup = groundedFollowup(text, turns, recent);
    if (followup !== undefined) {
        const [first, reply] = turns;
        return followup && !mismatchedDialogueSubject(first.body, reply.body)
            ? [first.row, reply.row]
            : [];
    }
    const reference = speechInterpretation(text, speakers);
    if (reference?.kind === 'unknown')
        return [];
    if (reference && recent && turns.length === 2) {
        const [first, last] = turns;
        const targeted = reference.kind !== 'speaker' || reference.speaker === last.speaker;
        const expressive = assertion(last.body) || rhetorical.test(last.body) || /连.{1,18}都(?:不|没)/u.test(last.body);
        if (targeted && expressive && !mismatchedDialogueSubject(first.body, last.body)) {
            if (reference.kind === 'last')
                return [last.row];
            // The turn addressing someone or responding to their stance supplies
            // the antecedent. Unrelated notices do not become a single exchange.
            const linked = contentWords(first.body).some((word) => word.length >= 2 && last.body.includes(word)) ||
                (/[你您咱]|[？?]/u.test(first.body) &&
                    /你|您|这[件个种]|可是|可不|才不|并不|当然|难道|连.{1,18}都/u.test(last.body));
            if (linked)
                return [first.row, last.row];
            if (reference.kind === 'speaker')
                return [last.row];
        }
    }
    const intending = intendedSpeaker(text);
    if (intending) {
        const last = turns.at(-1);
        const partner = turns.at(-2);
        const named = matchingParticipant(intending, speakers);
        return recent &&
            (last.speaker === named ||
                (!named &&
                    turns.length === 2 &&
                    partner.speaker !== last.speaker &&
                    addressedParticipant(intending, partner.body, last.speaker))) &&
            !last.asks &&
            statesIntention(last.body)
            ? named
                ? [last.row]
                : [partner.row, last.row]
            : [];
    }
    const focus = dialogueFocus(text, speakers, bodies, recent);
    const perspective = recent ? dialoguePerspective(text, speakers, bodies) : undefined;
    const { named, hits: matched } = focus;
    const abstract = focus.inferred || Boolean(perspective);
    if (focus.missingEntity)
        return [];
    if (!recent && !(focus.hasTopic && focus.referenced))
        return [];
    const ranked = await rankStates({ text, states: rows, config: semantic, signal });
    if (!ranked?.length)
        return [];
    const scores = new Map(ranked.map((r) => [r.key, r.score]));
    const score = (t) => scores.get(t.row.key) ?? 0;
    // “What was she doing?” embeds the pronoun and interrogative strongly.
    // Search for the requested kind of evidence as well, still using only the
    // original, independently authorized rows and the configured encoder.
    const facet = perspective && !['overview', 'attitude'].includes(perspective.kind) ? perspective : undefined;
    const aspect = facet && turns.length > 2
        ? await rankStates({ text: facet.expansion, states: rows, config: semantic, signal })
        : [];
    if (!aspect)
        return [];
    const aspects = new Map(aspect.map((r) => [r.key, r.score]));
    // A summary refers to the exchange as a whole. Recency selects the last
    // remark for “what did she mean?”, but often only a goodbye for a summary.
    const coverage = recent &&
        turns.length > 2 &&
        (reference?.kind === 'exchange' || perspective?.kind === 'overview')
        ? overviewCoverage(bodies)
        : [];
    const candidates = [];
    for (let i = 1; i < turns.length; i++) {
        const left = turns[i - 1], right = turns[i];
        if (left.asks && mismatchedDialogueSubject(left.body, right.body))
            continue;
        const describesSpeech = abstract && /意思|态度|口气|语气|看法/u.test(text) && rhetorical.test(right.body);
        if (left.speaker === right.speaker ||
            (!assertion(left.body) && !assertion(right.body) && !describesSpeech))
            continue;
        if (recent && acceptedProposal(text, bodies, i))
            return [left.row, right.row];
        const peak = Math.max(score(left), score(right));
        const literal = matched(left.body + ' ' + right.body);
        if (recent &&
            left.asks &&
            matched(left.body) &&
            relativeClockReply(left.body, right.body) &&
            sameClockEvent(text, left.body) &&
            turns.length === 2)
            return [left.row, right.row];
        if (!abstract && !literal && peak < 0.49)
            continue;
        // A literal topic locates the exchange. Its more elliptical neighbour
        // can supply the answer, so rank pairs, with a small speaker tie-break.
        const speakerScore = (t) => named.includes(t.speaker) && assertion(t.body) ? score(t) : 0;
        // With a deictic question about meaning, the latest complete exchange
        // resolves the reference more reliably than similarity to “meaning”.
        const order = recent ? i / (turns.length - 1) : 0;
        const focalScore = (t) => ((aspects.get(t.row.key) ?? score(t)) + 0.25 * score(t)) *
            (facet?.subject && t.speaker !== facet.subject ? 0.8 : 1) +
            (facet?.kind === 'relation' && /您|给我|帮我|请问|麻烦/u.test(t.body) ? 0.15 : 0);
        candidates.push({
            left,
            right,
            coverage: coverage[i - 1] ?? 0,
            rank: facet
                ? Math.max(focalScore(left), focalScore(right)) +
                    0.2 * Math.min(focalScore(left), focalScore(right)) +
                    0.04 * Number(left.asks && !right.asks)
                : (abstract ? 0.25 : 1) * peak +
                    0.25 * Math.min(score(left), score(right)) +
                    0.07 * Math.min(2, literal) +
                    0.06 * Math.max(speakerScore(left), speakerScore(right)) +
                    (abstract ? 0.65 : 0.1) * order,
        });
    }
    candidates.sort((a, b) => b.coverage - a.coverage || b.rank - a.rank);
    for (const { left, right } of candidates.slice(0, 3)) {
        const overlap = contentWords(left.body).some((t) => right.body.includes(t));
        // If a reply itself states the queried subject, its immediately preceding
        // question provides context even when their wording is quite different.
        // Matching only the question cannot establish that the reply answers it.
        const answeredTopic = left.asks && assertion(right.body) && matched(right.body) > 0;
        const answersWhere = perspective &&
            'action' in perspective &&
            perspective.action &&
            left.asks &&
            /怎么走|怎么去|到哪|在哪|哪[里儿]|什么地方/u.test(left.body) &&
            locatesAction(right.body, perspective.action);
        const elaborates = recent &&
            matched(left.body) > 0 &&
            assertion(right.body) &&
            ((left.asks && /[他她它](?:的|们|已|刚|就|说|还|也|要|想|有|去)/u.test(right.body)) ||
                /(?:就|要|选|挑|买|拿)最[\p{Script=Han}]{1,6}的[。！!]?$/u.test(right.body) ||
                Math.min(score(left), score(right)) >= 0.5);
        const addressedReply = (/[你您咱]/u.test(right.body) && /[我你您咱？?]/u.test(left.body)) ||
            (/[你您咱]/u.test(left.body) && /[我咱]/u.test(right.body));
        const respondsToPartner = Boolean(perspective) &&
            (left.asks || /[您你我咱]|抓紧|赶紧|请把|记得|别忘/u.test(left.body)) &&
            /(?:您|你|这(?:样|个|些)|那(?:样|个|些)|对不起|不好意思|^(?:别|先|得|请|不用|不必))/u.test(right.body);
        // Feedback can disagree with a presupposition or give an elliptical
        // answer. Two independent public notices do not have these speech acts.
        const reacting = recent &&
            (abstract || matched(left.body + ' ' + right.body) > 0) &&
            interpersonal.test(left.body) &&
            interpersonal.test(right.body) &&
            ((left.asks && questionForm.test(left.body)) || /[我你您咱]/u.test(left.body + right.body));
        const implicitReply = abstract &&
            ((/[他她]们?/u.test(left.body) && /又在|怎么会|难道/u.test(right.body)) ||
                (/我/u.test(left.body) &&
                    /^[\p{Script=Han}](?:上|好|着|下)[\p{Script=Han}]{1,8}[，,]/u.test(right.body)));
        const feedback = /^(?:[嗯唔哼哦噢嗨唉]|好[多些]|没(?:关系|事儿?|问题)|是啊|是呀|对呀|还没|不对|不是)[，,。.!！?？\p{Script=Han}]/u.test(right.body) ||
            (left.asks && /^(?:就|还是|不如|要不).{1,25}[吧啊呀！!。]$/u.test(right.body));
        const conversationalReply = /^(?:那我|那就|是[啊的呀]|好[的啊呀吧]|没错|可是|可我|不过|当然|不行|因为|所以|在我|我也|别忘|算了|没问题|就是|不去|得等)/u.test(right.body);
        if (!overlap &&
            !answeredTopic &&
            !answersWhere &&
            !elaborates &&
            !addressedReply &&
            !respondsToPartner &&
            !reacting &&
            !implicitReply &&
            !feedback &&
            !conversationalReply) {
            // Use unlabelled left content as query so a matching speaker label
            // cannot itself prove that the following sentence is a related reply.
            const related = await rankStates({
                text: left.body,
                states: [right.row],
                config: semantic,
                signal,
            });
            const conversational = /[我你您咱]/u.test(left.body + right.body) &&
                (left.asks || right.asks || /[呀嘛吧啦哟呢啊]/u.test(left.body + right.body));
            if (!related?.length || related[0].score < (conversational ? 0.41 : 0.48))
                continue;
        }
        return [left.row, right.row];
    }
    // A person's own statement can answer a directly attributed question
    // without borrowing an unrelated neighbouring line. Never quote a bare
    // question as their asserted answer.
    const own = turns.filter((t) => assertion(t.body) &&
        !mismatchedDialogueSubject(text, t.body) &&
        (!named.length || named.includes(t.speaker)) &&
        ((matched(t.body) > 0 && score(t) >= 0.43) ||
            (named.includes(t.speaker) &&
                abstract &&
                turns.filter((s) => s.speaker === t.speaker).length === 1)));
    return own.length === 1 ? [own[0].row] : [];
}
