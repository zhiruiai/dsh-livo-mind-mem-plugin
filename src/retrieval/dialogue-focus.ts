import { contentWords } from '../language/chinese.js';

// Remove discourse framing before looking for a repeated topic. In particular,
// the *unknown* in “是什么职业” need not be a word the speakers actually used.
const framing =
  /(?:这|那|一)?(?:段|次|场)?(?:对话|谈话|聊天|交谈)|(?:说话|对话)人|[他她]们?|双方|两(?:个)?人|我们|根据|关于|当时|刚才|那次|现在|可能|主要|大概|意思|态度|语气|口气|关系|时候|事情|问题|情况|内容|话题|打算|希望|建议|认为|觉得|担心|谈论|讨论|说话|得知|知道|看出|提到|说明|下面|下列|正确|选项|什么|为何|为什么|怎么(?:样)?|怎样|哪里|哪儿|哪一?项|如何|可以|是否|有何|从事|干什么|做什么|发生|[的是有能了说最在从要和对想做去着中样个地被呢吗呀么]/gu;
const unknownDimension =
  /(?:什么|怎样的|哪种)(?:样的)?(?:身份|职业|态度|口气|语气|意思|关系|心情|意图|环境|时间|时刻|地点|地方)|(?:在哪儿|在哪里)(?:工作|说话|交谈)/gu;
const references = /对话|谈话|聊天|交谈|刚才|那次|当时|说话人|[他她]们?|双方|两(?:个)?人/u;

/** Score each adjacent pair by the conversation vocabulary it covers.
 * Count a word once per turn, so repeating it within a long utterance
 * cannot give that pair extra weight. */
export function overviewCoverage(bodies: string[]): number[] {
  const terms = bodies.map((body) => new Set(contentWords(body)));
  const frequency = new Map<string, number>();
  for (const turn of terms)
    for (const word of turn) frequency.set(word, (frequency.get(word) ?? 0) + 1);
  return terms.slice(1).map((right, index) => {
    const covered = new Set([...terms[index], ...right]);
    let score = 0;
    for (const word of covered) score += frequency.get(word)!;
    return score;
  });
}

export function dialogueFocus(
  query: string,
  speakers: string[],
  bodies: string[],
  recent: boolean,
) {
  const named = speakers.filter((s) => query.includes(s));
  const subject = named.reduce((q, s) => q.replaceAll(s, ' '), query);
  // A kinship vocative can be shortened in speech, e.g. “姐姐” → “姐，…”.
  // Keep the stored labels intact even when this helps locate the exchange.
  const doubled = /^([\p{Script=Han}])\1(?=的|是|当时|怎么|说)/u.exec(subject);
  const vocative = Boolean(
    doubled &&
      bodies.some(
        (body) => body.startsWith(doubled[1] + '，') || body.startsWith(doubled[1] + ','),
      ),
  );
  const discourse = references.test(query);
  const referredTo = vocative ? subject.slice(2) : subject;
  const scope = discourse
    ? referredTo.replace(/听到|听见|这样的|所说的|时间|地点|职业|身份/gu, ' ')
    : referredTo;
  const residual = scope.replace(unknownDimension, ' ').replace(framing, ' ');
  const terms = contentWords(residual);
  // ICU may split an unfamiliar name into individual characters. Adjacent
  // character pairs within a remaining topic still anchor it to the source.
  const grams = (residual.match(/[\p{Script=Han}]{2,}/gu) ?? []).flatMap((word) =>
    Array.from({ length: word.length - 1 }, (_, i) => word.slice(i, i + 2)),
  );
  const anchors = [...new Set([...terms, ...grams])];
  const hits = (body: string) => anchors.filter((t) => body.includes(t)).length;
  const hasTopic = bodies.some((body) => hits(body) > 0);
  // A definite entity in a question is not an inference variable. A
  // similar passage about another named object cannot fill this role.
  const specified =
    /(?:提到的|说过的|谈到的|问过的|说起的)([\p{Script=Han}]{2,12}?)(?=几点|哪天|在哪|在哪里|是什么|怎么|何时|多少钱)/u.exec(
      subject,
    )?.[1];
  const missingEntity = Boolean(specified && !bodies.some((body) => body.includes(specified)));
  const referenced = named.length > 0 || discourse || vocative;
  const inferred =
    recent &&
    referenced &&
    (!anchors.length ||
      (/为什么.{0,2}(?:认为|觉得|感到)|(?:怎样|怎么).{0,3}(?:认为|觉得)/u.test(query) &&
        terms.length === 1 &&
        terms[0].length <= 2));
  return { named, referenced, hasTopic, inferred, hits, missingEntity };
}
