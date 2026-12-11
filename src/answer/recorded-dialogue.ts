import { sensitiveBoundaryInput } from '../language/boundaries.js';
import { speakerLine } from '../language/speaker-line.js';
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
