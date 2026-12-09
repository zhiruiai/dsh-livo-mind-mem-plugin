import { contentWords } from '../language/chinese.js';
import { speakerLine } from '../language/speaker-line.js';
const timeLimit = 120_000;
const revision = /撤回|收回|作废|说错|更正|取消|不再|不要再提|别再提|不要记|忘掉/u;
const framing = /请问|上回|上次|先前|之前|那[次段]|这[次段]|当时|刚才|记得|还记得|对话|聊天|交谈|谈话|说过|提到|说的|说了|问的|谈到|讨论|怎么(?:说|样)?|什么|为什么|如何|哪[里儿个]|几点|是谁|时候|答复|回答|回复|意见|建议|安排|关于|[他她]们|两人|双方/gu;
/** Locate a whole exchange in the newest-first, authorized observation view.
 * A vague reference may use a compact standalone dialogue. In a mixed history
 * require a unique topic match before allowing the pair selector to see it. */
export function locateDialogueHistory(query, observations) {
    if (observations.length < 2)
        return [];
    const labels = observations.map((r) => speakerLine(r.value));
    if (!labels.some(Boolean))
        return [];
    const people = /([\p{Script=Han}·]{2,4})[和与跟]([\p{Script=Han}·]{2,4}?)(?:的对话|当时|上次|之前|聊|谈|讨论|说)/u.exec(query.replace(/^(?:请问|请回忆|还记得)/u, ''));
    if (observations.length <= 12 &&
        labels.every(Boolean) &&
        observations[0].at - observations.at(-1).at <= timeLimit)
        return !people || people.slice(1).every((name) => labels.some((r) => r?.speaker === name))
            ? observations
            : [];
    const choices = [];
    for (let start = 0; start < observations.length;) {
        if (!labels[start]) {
            start++;
            continue;
        }
        let end = start + 1;
        while (end < observations.length &&
            labels[end] &&
            observations[end - 1].at - observations[end].at <= timeLimit)
            end++;
        const block = observations.slice(start, end);
        const turns = labels.slice(start, end);
        const newerEnd = start;
        start = end;
        if (block.length < 2 || block.length > 12 || block[0].at - block.at(-1).at > timeLimit)
            continue;
        const names = new Set(turns.map((t) => t.speaker));
        if (names.size !== 2)
            continue;
        const named = [...names].filter((s) => query.includes(s));
        if (people && (!names.has(people[1]) || !names.has(people[2])))
            continue;
        const words = [
            ...new Set(contentWords(named.reduce((q, s) => q.replaceAll(s, ' '), query).replace(framing, ' '))),
        ];
        const topics = words.filter((t) => turns.some((turn) => turn.body.includes(t)));
        if (topics.length < (named.length ? 1 : 2))
            continue;
        if (!named.length && !/谈话|对话|提到|说过|讨论|聊到|他们|她们|两人|双方/u.test(query))
            continue;
        // A later correction can refer to this exchange elliptically. Withhold
        // it unless the correction is explicitly attributed to another speaker.
        for (let i = 0; i < newerEnd; i++) {
            if (revision.test(observations[i].value) &&
                (!labels[i] ||
                    names.has(labels[i].speaker) ||
                    topics.some((t) => observations[i].value.includes(t))))
                return [];
        }
        if (block.some((row) => revision.test(row.value)))
            return [];
        choices.push(block);
        if (choices.length > 1)
            return [];
    }
    return choices[0] ?? [];
}
