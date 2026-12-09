import { englishTerms } from './english-recall.js';
// A speaker label belongs to the supplied quotation. It does not identify
// the owner of a memory; the caller has already established that scope.
const name = String.raw `(?:(?:Dr|Mr|Mrs|Ms|Prof)\.?\s+)?[A-Z][\p{L}'’-]*(?:\s+[A-Z][\p{L}'’-]*){0,3}`;
const labelled = new RegExp(`^(${name})(?:\\s*\\([^()\\n]{1,80}\\))?[.:]\\s+(.+)$`, 'u');
const reported = new RegExp(`^(${name})\\s+(asked|replied|answered|responded|suggested|recommended|proposed)\\b(.+)$`, 'u');
const verb = 'answer|reply|respond|suggest|recommend|propose|say|tell';
const noun = 'answer|reply|response|suggestion|recommendation|proposal';
const asksForReply = new RegExp(`\\b(?:${verb}|${noun})\\b`, 'iu');
const advice = '(?:(?:my|our|his|her|their|the|that|this|earlier|original|previous|prior)\\s+)*(?:recommendation|advice|suggestion|proposal|reply|answer|statement)\\b';
const withdrawal = new RegExp(`^(?:(?:retract(?:ed)?|withdr(?:aw|ew)|rescind(?:ed)?|revok(?:e|ed)|t(?:ake|ook) back)\\s+${advice}|no longer (?:recommends?|suggests?)\\b)`, 'iu');
const renewal = new RegExp(`^(?:reaffirm(?:ed)?|reinstat(?:e|ed)|stand by|stood by)\\s+${advice}`, 'iu');
const restated = /^(?:(?:now|again|still)\s+)?(?:recommend(?:ed)?|suggest(?:ed)?|propos(?:e|ed))\s+/iu;
const reportedAction = new RegExp(`^(${name})\\s+(.+)$`, 'u');
// The subject must perform the withdrawal. A speaker reporting somebody
// else's change of mind cannot retract the original speaker's statement.
function changeOfAdvice(row) {
    const quoted = labelled.exec(row.value);
    const action = quoted ?? reportedAction.exec(row.value);
    if (!action)
        return;
    const body = quoted ? /^(?:I|we)\s+(.+)$/iu.exec(action[2])?.[1] : action[2];
    if (!body || /\?/u.test(body))
        return;
    const change = { row, speaker: action[1], body };
    if (withdrawal.test(body))
        return { ...change, kind: 'withdrawn' };
    if (renewal.test(body))
        return { ...change, kind: 'renewed' };
    if (restated.test(body))
        return { ...change, kind: 'restated' };
}
const questionWords = new Set([
    ...verb.split('|'),
    ...noun.split('|'),
    'question',
    'initially',
    'finally',
    'first',
    'next',
    'then',
]);
function turn(text) {
    const label = labelled.exec(text);
    if (label)
        return { speaker: label[1], body: label[2], asks: /\?\s*$/u.test(label[2]), reported: false };
    const report = reported.exec(text);
    if (report)
        return { speaker: report[1], body: report[3], asks: report[2] === 'asked', reported: true };
}
/** Match a short, explicitly attributed exchange when the query names the
 * respondent. The preceding question can locate an answer but cannot itself
 * serve as that answer. Ambiguous exchanges retain the usual ranking. */
export function englishDialogueReply(query, newestFirst, canUse) {
    if (!asksForReply.test(query))
        return;
    const queryWords = new Set(englishTerms(query).filter((w) => !questionWords.has(w)));
    const candidates = [];
    for (let i = 1; i < newestFirst.length; i++) {
        const anchor = newestFirst[i], answer = newestFirst[i - 1];
        const gap = answer.at - anchor.at;
        if (gap <= 0 || gap > 120_000)
            continue;
        // Timestamps alone cannot order simultaneous turns.
        if (newestFirst[i + 1]?.at === anchor.at || newestFirst[i - 2]?.at === answer.at)
            continue;
        const prompt = turn(anchor.value);
        if (!prompt?.asks)
            continue;
        const response = turn(answer.value);
        if (!response || response.asks || prompt.speaker === response.speaker)
            continue;
        // Bind the name to the reply verb; a mention elsewhere can name the
        // questioner, an addressee, or someone the pair is merely discussing.
        const speaker = response.speaker.replace(/\./gu, '\\.');
        const requested = new RegExp(`\\b${speaker}\\s+(?:(?:initially|originally|previously|first|then|finally)\\s+)?(?:${verb})\\b|\\b${speaker}['’]s\\s+(?:${noun})\\b`, 'iu');
        if (!requested.test(query))
            continue;
        const names = new Set(englishTerms(prompt.speaker + ' ' + response.speaker));
        const topic = [...new Set(englishTerms(prompt.body))].filter((w) => !names.has(w) && queryWords.has(w));
        if (topic.length < 2)
            continue;
        // An unrelated remark from the named person may immediately follow a
        // question. Require an answer cue, a short elliptical answer, or shared topic.
        const words = englishTerms(response.body);
        const responsive = response.reported ||
            /^(?:yes|no|because|perhaps|probably|try|use|let['’]s)\b|\b(?:suggest|recommend|propose|should|would)\b/iu.test(response.body) ||
            (words.length <= 2 && !/\b(?:me|my|I|we|our)\b/iu.test(response.body)) ||
            words.some((w) => topic.includes(w));
        if (responsive && canUse(anchor, true) && canUse(answer))
            candidates.push({ answer, anchor, speaker: response.speaker, topic });
    }
    if (!candidates.length)
        return;
    candidates.sort((a, b) => b.topic.length - a.topic.length);
    const changes = newestFirst
        .map(changeOfAdvice)
        .filter((change) => change !== undefined)
        .filter((change) => canUse(change.row));
    const historic = /\b(?:originally|initially|at first)\b|\bbefore .{0,60}(?:withdr|retract|chang)/iu.test(query);
    let revoked;
    const current = [];
    for (const c of candidates) {
        const relevant = changes.filter((change) => {
            if (change.speaker !== c.speaker ||
                change.row.at < c.answer.at ||
                change.row.id === c.answer.id)
                return false;
            const terms = new Set(englishTerms(change.body));
            return c.topic.filter((t) => terms.has(t)).length >= 2;
        });
        const removed = relevant.find((change) => change.kind === 'withdrawn');
        if (removed) {
            if (historic)
                return [removed.row, c.answer];
            const latest = relevant[0];
            if (latest.row.at > removed.row.at && latest.kind === 'restated')
                current.push({ rows: [latest.row], score: c.topic.length });
            else if (latest.row.at > removed.row.at && latest.kind === 'renewed')
                current.push({ rows: [latest.row, c.answer], score: c.topic.length });
            else
                revoked ??= [removed.row];
        }
        else {
            const rows = canUse(c.anchor) ? [c.answer, c.anchor] : [c.answer];
            current.push({ rows, score: c.topic.length });
        }
    }
    if (current[0] && current[0].score !== current[1]?.score)
        return current[0].rows;
    // Never fall back to the original answer after a verified withdrawal.
    return revoked;
}
