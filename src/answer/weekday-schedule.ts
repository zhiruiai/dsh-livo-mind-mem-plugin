import { speakerLine } from '../language/speaker-line.js';
import type { Observation } from '../memory/types.js';

const question =
  /^(?:那(?:么)?|那么请问|请问)?(?:星期|礼拜|周)([一二三四五六日天])(?:能|可以)(?:坐|乘坐|搭乘)(这(?:趟|班|艘|列)(?:船|车|列车|班车|客轮|渡轮)|[\p{Script=Han}A-Za-z0-9]{1,12}(?:号|线))吗[？?]?$/u;
const schedule =
  /^([\p{Script=Han}A-Za-z0-9]{1,12}(?:号|线))只(?:在|于)(?:每个?)?(?:星期|礼拜|周)([一二三四五六日天])(?:开|开航|开行|运行|发车|发船|出发)[。.]?$/u;
const ambiguous =
  /如果|假如|假设|一般|也许|通常|不确定|估计|以前|改为|更正|停运|节假日|除外|好像|听说|(?:和|与|或|还是|以及|除了)/u;

export function weekdayTripQuestion(text: string) {
  const parts = question.exec(text.trim());
  return parts ? { day: parts[1].replace('天', '日'), service: parts[2] } : null;
}

type Source = { id: string; at: number; text: string; excerpt?: string; sourceForm?: string };
type Visible = Pick<Observation, 'id' | 'at' | 'value'>;

// A weekly operating day describes the recorded schedule. It does not
// establish live availability, ticket inventory or permission to book.
export function recordedWeekdayAnswer(
  query: NonNullable<ReturnType<typeof weekdayTripQuestion>>,
  sources: readonly Source[],
  visible: readonly Visible[],
  now: number,
): string | null {
  if (
    !sources.length ||
    sources.length > 2 ||
    new Set(sources.map((e) => e.id)).size !== sources.length
  )
    return null;
  const [last, previous, ...older] = [...visible].sort((a, b) => b.at - a.at);
  if (
    !last ||
    !previous ||
    last.at <= previous.at ||
    now < last.at ||
    now - last.at > 30 * 60_000 ||
    last.at - previous.at > 120_000 ||
    older[0]?.at === previous.at
  )
    return null;
  const pair = [last, previous];
  if (
    !sources.some((e) => e.id === last.id) ||
    !sources.every(
      (e) =>
        e.id &&
        e.sourceForm !== 'excerpt' &&
        (!e.excerpt || e.excerpt === e.text) &&
        pair.some((r) => e.id === r.id && e.at === r.at && e.text === r.value),
    )
  )
    return null;
  const asked = speakerLine(previous.value),
    said = speakerLine(last.value);
  if (
    !asked ||
    !said ||
    asked.speaker === said.speaker ||
    !asked.asks ||
    ambiguous.test(asked.body) ||
    ambiguous.test(said.body)
  )
    return null;
  const line = schedule.exec(said.body);
  if (!line) return null;
  const service = line[1],
    day = line[2].replace('天', '日');
  const [prefix, suffix, ...more] = asked.body.split(service);
  if (
    more.length ||
    suffix == null ||
    !/^(?:(?:去|到|开往|驶往)[\p{Script=Han}]{1,9}的)?(?:客船|渡船|渡轮|客轮|游船|火车|动车|列车|班车|公交车|巴士)?$/u.test(
      prefix,
    ) ||
    !/^(?:哪天|星期几|周几|礼拜几)(?:开|开航|开行|运行|发车|发船|出发)[？?]$/u.test(suffix) ||
    older.some((row) => row.value.includes(service))
  )
    return null;
  const relative = query.service.startsWith('这');
  if (!relative && query.service !== service) return null;
  const boat = /船|轮/u.test(query.service);
  if (
    relative &&
    (boat ? /火车|动车|列车|班车|公交车|巴士|发车/u : /客船|渡船|渡轮|客轮|游船|开航|发船/u).test(
      prefix + suffix + said.body,
    )
  )
    return null;
  const verdict = query.day === day ? '可以' : '不能';
  return (
    (relative ? '如果你指的是' + service + '，' : '') +
    '按记录的班期，星期' +
    query.day +
    verdict +
    '乘坐。' +
    said.speaker +
    '当时说：“' +
    said.body +
    '”'
  );
}
