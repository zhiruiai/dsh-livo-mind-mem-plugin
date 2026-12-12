import { contentWords } from '../language/chinese.js';
import { matchingParticipant } from './dialogue-perspective.js';
// All three frames consume the whole question. A noun, name or subordinate
// clause left over in the request can introduce a new issue or a third person.
const answer = /^(?:当时|后来|最后|刚才)?(?:是)?(?:怎么|怎样)(?:回答|答复|回复|回应)(?:的|这个问题的)?$/u;
const reason = /^(?:(?:当时|刚才)?(?:为什么|为何)(?:会|要)?(?:这|那)(?:么|样)(?:说|回答|回复|解释|决定|选)|(?:这|那)(?:是)?(?:为什么|什么原因))$/u;
const choice = /^(?:后来|最后|最终|到底)?(?:选|挑|定)(?:中|下|下来|了|的)?(?:的)?(?:是)?哪(?:一)?(?:个|种|项|边|处|里|儿)$/u;
const shifts = /(?:换个|换一?个|另一个|别的)(?:话题|问题)|另外一件事|先不说|先不谈|话说回来|话题先放/u;
function answersChoice(prompt, reply) {
    const alternatives = prompt.replace(/[呢吗]?[？?。！!]+$/u, '').split(/还是|或者/u);
    if (alternatives.length !== 2 || /[？?。！!，,]/u.test(alternatives[1]))
        return false;
    // The selected phrase must be the end of precisely one offered alternative.
    // A shared action, an undecided reply or a new sentence about one option
    // (e.g. "码头下雨了吧") does not bind the choice.
    const stated = reply.replace(/[。！!]+$/u, '');
    const selection = /^(?:那)?(?:我|我们|咱们)?(?:就|还是)?(?:选|挑|定|要|去|用|坐|住|留在|拿)([\p{Script=Han}]{2,16}?)吧?$/u.exec(stated)?.[1] ?? /^([\p{Script=Han}]{2,12})吧$/u.exec(stated)?.[1];
    return Boolean(selection && alternatives.filter((option) => option.endsWith(selection)).length === 1);
}
/** Resolve an elided question only when its answer has a matching speech
 * act in one complete, identified question-and-answer exchange. Undefined
 * leaves an unrelated question to ordinary retrieval. False is an unresolved
 * reference, e.g. the speaker asked about was not the person who replied. */
export function groundedFollowup(query, turns, recent) {
    const text = query
        .trim()
        .replace(/^请问[，,]?\s*/u, '')
        .replace(/(?:呢|呀)?[？?。]?$/u, '');
    const speakers = [...new Set(turns.map((turn) => turn.speaker))];
    const bare = reason.test(text) || choice.test(text) || answer.test(text);
    const subject = !bare &&
        /^([\p{Script=Han}·]{1,8}?)(?=(?:刚才|当时|后来|最后|最终|到底|是怎么|怎么|怎样|为什么|为何|选了|选的|挑的|定的))/u.exec(text)?.[1];
    const predicate = subject ? text.slice(subject.length) : text;
    const cause = reason.test(predicate);
    const choose = choice.test(predicate);
    if (!cause && !choose && !answer.test(predicate))
        return;
    if (!recent || turns.length !== 2)
        return false;
    const [first, last] = turns;
    if (first.speaker === last.speaker ||
        !first.asks ||
        last.asks ||
        shifts.test(first.body + ' ' + last.body) ||
        /如果|假如|要是|据说|听说|(?:他|她|别人|同事)说/u.test(last.body))
        return false;
    if (subject && !/^(?:对方|回答者|回答的人)$/u.test(subject)) {
        // A collective outcome requires a collective commitment. Singular
        // pronouns can only resolve to an explicitly gender-labelled speaker.
        if (/^(?:两人|双方|[他她]们)$/u.test(subject)) {
            if (!choose || !/[咱我]们|就这么定/u.test(last.body))
                return false;
        }
        else {
            const label = subject === '他' ? '男方' : subject === '她' ? '女方' : subject;
            if (matchingParticipant(label, speakers) !== last.speaker)
                return false;
        }
    }
    if (choose)
        return answersChoice(first.body, last.body);
    const requestsReason = /为(?:什么|何)|什么原因|怎么(?:会|回事)|怎么就/u.test(first.body);
    const statesReason = /^(?:(?:那|这|主要|那主要|这主要|就)(?:是)?|是)?(?:因为|由于).{2,}/u.test(last.body);
    const overlap = contentWords(first.body).some((word) => last.body.includes(word));
    if (cause)
        return statesReason && (requestsReason || overlap);
    return ((statesReason && requestsReason) ||
        answersChoice(first.body, last.body) ||
        (overlap && /[你您咱]|[吗呢][？?]/u.test(first.body)) ||
        (/[你您](?!们)/u.test(first.body) &&
            /^(?:可以|不能|不行|能啊|行啊|好[的啊]|没问题|没错|当然|我愿意)[。！!]?$/u.test(last.body)));
}
