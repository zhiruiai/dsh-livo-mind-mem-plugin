import { zhQuestion } from './turn-intent.js';
import type { Observation } from '../memory/types.js';

// Only a direct change of subject by the conversation owner starts a new
// context. Speaker-labelled quotations, reported speech, negations and a
// suggestion framed as a question must not invalidate the owner's context.
const change =
  /^(?:(?:好[的吧]?|行)[，,。！!]\s*)?(?:(?:咱们|我们|我想|现在|先)\s*)*(?:(?:换(?:一?个|一下)?|切换(?:一下)?)(?:新(?:的)?)?(?:话题|主题)|(?:聊|说|谈)点(?:儿)?别的|另(?:说|聊|谈)一件事)(?:吧)?(?=[，,。！!；;：:\s]|$)/u;
const questionWithoutSubject =
  /^(?:(?:我(?:们)?|咱们|[他她它]们?|接下来|现在|最后|还|又|要|该|应该|能|得|可以|是|在|去|走|从|坐|选|挑|到|用|拿|等)\s*)*(?:哪(?:一)?[个处边里儿天扇道条座种班站张次]|几[点时天个]|何时|什么时候|多久|多少|怎么(?:办|走|去|选|做)|为什么(?:这样|这么))[\p{Script=Han}]{0,6}[？?。]?$/u;

export function needsCurrentTopic(text: string): boolean {
  const q = text.trim().replace(/^请问[，,]?\s*/u, '');
  if (!zhQuestion.test(q)) return false;
  // An explicit request to return to a named earlier subject uses ordinary
  // historical retrieval, even if it begins with a conversational “那”.
  if (/(?:回到|回顾|回头说|先前|之前|上次|当时|说过的|提过的|谈过的)/u.test(q)) return false;
  const predicate = q.replace(/^(?:那(?:么|之后|接下来)?|这样的话|所以|接下来)[，,]?\s*/u, '');
  // A discourse connective by itself is insufficient: "那我的昵称是什么"
  // and "那纸艺馆几点关门" have their own explicit subject.
  return questionWithoutSubject.test(predicate);
}

export function currentTopic(text: string, observations: Observation[]) {
  const start = observations.find((row) => change.test(row.value.trim()));
  if (!start) return;
  const remainder = start.value
    .trim()
    .replace(change, '')
    .replace(/^[\s，,。！!；;：:]+/u, '');
  // A change and an answer may be written in the same message. Count that
  // message only if the new clause actually gives the requested value.
  const event = /(?:几点(?:钟)?|什么时候|何时)([\p{Script=Han}]{2,8}?)(?:呢|呀)?[？?。]?$/u.exec(
    text,
  )?.[1];
  const venue = /(?:哪[里儿处]|什么地方)(集合|见面|上车|取件|出发|报到)/u.exec(text)?.[1];
  const supported = Boolean(
    remainder &&
      !/[？?，,；;]|如果|可能|更正|撤回|不|没|据说/u.test(remainder) &&
      ((event &&
        remainder.includes(event) &&
        /[零〇一二两三四五六七八九十\d]{1,3}(?:点|时|[:：]\d{2})/u.test(remainder)) ||
        (/门|入口|出口/u.test(text) &&
          /(?:走|进|从)[\p{Script=Han}]{1,10}门(?:进|入)?[。！!]?$/u.test(remainder)) ||
        (venue &&
          new RegExp('(?:在|位于)[\\p{Script=Han}]{2,15}' + venue + '[。！!]?$', 'u').test(
            remainder,
          ))),
  );
  const newer = observations.filter((row) => row.at > start.at);
  return {
    start: { at: start.at, ...(supported && { id: start.id }) },
    hasEvidence: supported || newer.some((row) => !/[？?]\s*$/u.test(row.value)),
    initialAnswer: supported && newer.length === 0 ? start : undefined,
  };
}
