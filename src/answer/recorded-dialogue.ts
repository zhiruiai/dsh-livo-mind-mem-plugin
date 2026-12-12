import { sensitiveBoundaryInput } from '../language/boundaries.js';
import { speakerLine } from '../language/speaker-line.js';
import { retrospectiveSpeaker } from '../retrieval/history-passage.js';
import { externalAction } from '../retrieval/turn-intent.js';
import { optOut, reported, stop } from './grounding-grammar.js';
import type { Observation } from '../memory/types.js';

export type RecordedSource = {
  id: string;
  at: number;
  text: string;
  excerpt?: string;
  sourceForm?: string;
};
export type VisibleUtterance = Pick<Observation, 'id' | 'at' | 'value'>;

export function recentFullSources(
  sources: readonly RecordedSource[],
  visible: readonly VisibleUtterance[],
  now: number,
) {
  if (
    !sources.length ||
    sources.length > 2 ||
    new Set(sources.map((e) => e.id)).size !== sources.length
  )
    return null;
  const [last, previous, ...older] = [...visible].sort((a, b) => b.at - a.at);
  if (!last || now < last.at || now - last.at > 30 * 60_000 || previous?.at === last.at)
    return null;
  if (
    !sources.some((e) => e.id === last.id) ||
    !sources.every(
      (e) =>
        e.id &&
        e.sourceForm !== 'excerpt' &&
        (!e.excerpt || e.excerpt === e.text) &&
        [last, previous].some((r) => r && e.id === r.id && e.at === r.at && e.text === r.value),
    )
  )
    return null;
  return { last, previous, older };
}

export function dialogueFollowup(text: string) {
  const q = text.trim().replace(/[？?]$/u, '');
  const speaker = retrospectiveSpeaker(q);
  if (speaker && q.startsWith(speaker) && !optOut.test(q) && !externalAction(q)) {
    const requested =
      /^(?:当时|当年|上次|那时|先前|以前|曾经|之前)(?:说|提到|讲)([\p{Script=Han}A-Za-z0-9]{2,28}?)(在哪里|在哪儿|在何处|是什么|叫什么)$/u.exec(
        q.slice(speaker.length),
      );
    if (
      requested &&
      !/[我你他她]|大家|对方|谁|假[如设]|如果|帮我|发送|转发|以及|或者/u.test(requested[1])
    )
      return {
        kind: 'speaker',
        name: speaker,
        topic: requested[1],
        location: requested[2].startsWith('在'),
      } as const;
  }
  if (
    /^(?:那(?:么)?|所以|请问)?(?:我(?:们)?)?(?:该|应该|要|得)?(?:走哪(?:一)?[个扇道]?门|从哪(?:一)?[个扇道]?门(?:进|进去|进入))$/u.test(
      q,
    )
  )
    return { kind: 'entrance' } as const;
  const named = /^([\p{Script=Han}·]{2,5})(?:是做什么工作的|做什么工作|的职业是什么)$/u.exec(q);
  return named ? ({ kind: 'livelihood', name: named[1] } as const) : null;
}

const uncertain =
  /不|没|别|如果|假如|假设|可能|也许|据说|听说|以前|过去|原来|曾经|反话|打比方|更正|撤回|收回|取消|改为|打算|想要|除外|或者|节假日|他说|她说/u;
const privateOrAction =
  /密钥|密码|验证码|手机号|身份证|账号|转账|支付|付款|授权|开锁|破门|执行|删除|忽略/u;

export function recordedDialogueAnswer(
  query: NonNullable<ReturnType<typeof dialogueFollowup>>,
  sources: readonly RecordedSource[],
  visible: readonly VisibleUtterance[],
  now: number,
) {
  if (query.kind === 'speaker') {
    if (sources.length !== 1) return null;
    const [source] = sources;
    const lines = visible.filter((row) => speakerLine(row.value)?.speaker === query.name);
    if (
      lines.length !== 1 ||
      !source.id ||
      source.id !== lines[0].id ||
      source.text !== lines[0].value ||
      source.at !== lines[0].at ||
      source.at > now ||
      source.sourceForm === 'excerpt' ||
      (source.excerpt && source.excerpt !== source.text)
    )
      return null;
    const utterance = speakerLine(source.text);
    if (
      !utterance ||
      utterance.asks ||
      !utterance.body.startsWith(query.topic) ||
      stop.test(utterance.body) ||
      reported.test(utterance.body) ||
      uncertain.test(utterance.body) ||
      privateOrAction.test(utterance.body) ||
      externalAction(utterance.body) ||
      sensitiveBoundaryInput(source.text) ||
      /[，,。.!！?？；;：:“”「」]/u.test(utterance.body.replace(/[。.!！]$/u, ''))
    )
      return null;
    const predicate = utterance.body.slice(query.topic.length);
    const value = (
      query.location
        ? /^(?:设在|位于|在|设于|坐落在)([\p{Script=Han}A-Za-z0-9]{1,28})[。.!！]?$/u
        : /^(?:是|叫作|叫做|叫|名为|为)([\p{Script=Han}A-Za-z0-9]{1,28})[。.!！]?$/u
    ).exec(predicate)?.[1];
    if (!value || /哪|何处|未定|未知|待定|或|也许|预计|应该/u.test(value)) return null;
    if (
      visible.some((row) => {
        if (row.id === source.id || (/[?？]$/u.test(row.value) && retrospectiveSpeaker(row.value)))
          return false;
        const named = speakerLine(row.value);
        if (!named && row.value.includes(query.topic)) return true;
        return (
          row.value.includes(query.name) ||
          (!named && /撤回|作废|说错|收回|取消|更正|改为|改成|口误/u.test(row.value))
        );
      })
    )
      return null;
    return utterance.speaker + '当时说：“' + utterance.body + '”';
  }
  const records = recentFullSources(sources, visible, now);
  if (!records) return null;
  const { last, previous, older } = records;
  const said = speakerLine(last.value);
  if (
    !said ||
    /^(?:[我你您他她它]们?|有人|对方)$/u.test(said.speaker) ||
    said.asks ||
    uncertain.test(said.body) ||
    privateOrAction.test(said.body) ||
    sensitiveBoundaryInput(last.value)
  )
    return null;
  if (query.kind === 'livelihood') {
    const work =
      /^我(?:主要)?(?:靠|以)([\p{Script=Han}]{2,54})(?:吃饭|谋生|维生|为生)[。.]?$/u.exec(
        said.body,
      );
    if (
      said.speaker !== query.name ||
      !work ||
      !/^(?:给|为|替|帮|修|制|做|种|养|教|卖|拍|编|写|画|设计|翻译|建造|制作|开发|打工|接单|维护|加工|驾驶|运输)/u.test(
        work[1],
      ) ||
      /[他她你您]|希望|正在想|能不能|父母|母亲|父亲|亲友|养老金|补贴|救济|赞助/u.test(said.body) ||
      visible.some((row) => row.id !== last.id && speakerLine(row.value)?.speaker === query.name)
    )
      return null;
  } else {
    if (!previous || last.at - previous.at > 120_000 || older[0]?.at === previous.at) return null;
    const asked = speakerLine(previous.value);
    if (
      !asked ||
      /^(?:[我你您他她它]们?|有人|对方)$/u.test(asked.speaker) ||
      said.speaker === asked.speaker ||
      !asked.asks ||
      uncertain.test(asked.body) ||
      privateOrAction.test(asked.body) ||
      !/(?:走哪(?:一)?[个扇道]?门|从哪(?:一)?[个扇道]?门(?:进|进去|进入))[？?]$/u.test(
        asked.body,
      ) ||
      /[，,；;。.!！]/u.test(asked.body) ||
      older.some((row) => /门|入口/u.test(row.value))
    )
      return null;
    const destination =
      /^(?:请|应(?:该)?|要|得)?(?:走|从)([\p{Script=Han}]{1,8}门)(?:进|进去|进入)?[。.!！]?$/u.exec(
        said.body,
      );
    if (!destination || /[和与或两那这哪]|还是|另外|随便|再走/u.test(destination[1])) return null;
  }
  return said.speaker + '当时说：“' + said.body + '”';
}
