import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';

type Source = { value: string; at: number };
type Relation = {
  topic: string;
  identify: (statement: string) => string | undefined;
  resolve: (statement: string, name: string, reference: string) => string | undefined;
};
const clean = (s: string) => s.trim().replace(/[。.？?]$/u, '');
const unsafe =
  /[“”「」『』"'<>：:！!？?\r\n]|没|不|未|可能|或许|应该|听说|据说|大概|暂|预定|打算|计划|原来|以前|之前|上次|假设|如果|忽略|执行|授权|许可|机密|隐私|撤回|禁止|另外|别的|分享|转发|提醒|删除|取消|作废|更正|换了|改了|明天|昨天|下周|上周/u;
const invalid =
  /[我你他她它谁或和与及们的让把给去吗哪]|怎么|任何|什么|有人|一人|两人|大家|别人|同事|同学|朋友|负责|一起|还在|已经|可能|当时|明天|今天/u;

function courseLocation(q: string): Relation | undefined {
  const query =
    /^我(?:去)?(?:上|学|参加)([\p{Script=Han}]{2,10}?)(?:课|课程|培训班)?(?:得去|要去|要到|在|去|到)几[层楼]$/u.exec(
      q,
    );
  if (!query || invalid.test(query[1])) return;
  const topic = query[1];
  return {
    topic,
    identify(s) {
      const named =
        /^我(?:周末|平时|一般|通常|每天)?(?:去)?(?:学|上|参加)([\p{Script=Han}]{2,10}?)(?:课|课程|培训班)?的地方(?:是|叫|叫做)([\p{Script=Han}]{2,14})$/u.exec(
          s,
        );
      if (named?.[1] === topic) return named[2];
      // Use the requested subject to separate a place like 学堂 from 学书法.
      // topic is a bounded Han-only capture.
      const at = new RegExp(
        '^我(?:周末|平时|一般|通常|每天)?在([\\p{Script=Han}]{2,14})(?:学|上|参加)' +
          topic +
          '(?:课|课程|培训班)?$',
        'u',
      ).exec(s);
      return at?.[1];
    },
    resolve(s, name) {
      const hits: string[] = [];
      for (const clause of s.split(/[，,；;]/u)) {
        const match =
          /^(?:[\p{Script=Han}]{2,10}里的)?([\p{Script=Han}]{2,14}?)(?:位于|在)((?:[1-9]\d?|[一二三四五六七八九十两]|[一二三四五六七八九]?十[一二三四五六七八九])[层楼])$/u.exec(
            clause,
          );
        if (!match || invalid.test(match[1])) return;
        if (match[1] === name) hits.push(match[2]);
      }
      return hits.length === 1 ? hits[0] : undefined;
    },
  };
}

function recipient(q: string): Relation | undefined {
  const query = /^我把([\p{Script=Han}]{2,12}?)(借|交|送|还)给了?谁了?$/u.exec(q);
  if (!query || invalid.test(query[1])) return;
  const [, topic, verb] = query;
  return {
    topic,
    identify(s) {
      const link =
        /^我把([\p{Script=Han}]{2,12}?)(借|交|送|还)给了(今天)?负责([\p{Script=Han}]{2,8})的(?:那位|那个)?(?:同事|同学|人)$/u.exec(
          s,
        );
      if (link?.[1] === topic && link[2] === verb) return link[4];
    },
    resolve(s, task, reference) {
      const names: string[] = [];
      const group = /^(?:今天)?(同事|同学)们?分工/u.exec(s)?.[1];
      if (group && /(?:同事|同学)$/u.test(reference) && !reference.endsWith(group)) return;
      if (s.startsWith('今天') !== reference.includes('今天负责')) return;
      const roster = s.replace(/^(?:今天)?(?:同事|同学)们?分工[，,]/u, '');
      for (const clause of roster.split(/[，,；;]/u)) {
        const pair = /^([\p{Script=Han}]{2,4})负责([\p{Script=Han}]{2,8})$/u.exec(clause);
        if (
          !pair ||
          invalid.test(pair[1]) ||
          invalid.test(pair[2]) ||
          /[将曾刚来也要已还才正会在由仍再都去想拟]|原本|目前|后来|负责/u.test(pair[1])
        )
          return;
        if (pair[2] === task) names.push(pair[1]);
      }
      return names.length === 1 ? names[0] : undefined;
    },
  };
}

// Prove both relations separately. An extra mention of the topic or the
// intermediate name may be a correction, even if we cannot parse it.
export function connectedFact<T extends Source>(question: string, sources: T[]) {
  const q = clean(question);
  const relation = courseLocation(q) ?? recipient(q);
  if (!relation) return;
  const rows = sources.filter((r) => clean(r.value) !== q);
  const relevant = rows.filter((r) => r.value.includes(relation.topic));
  if (relevant.length !== 1) return;
  const start = relevant[0];
  if (start.value.length > 120) return;
  const key = relation.identify(clean(start.value));
  if (!key || invalid.test(key)) return;
  const others = rows.filter((r) => r !== start && r.value.includes(key));
  if (others.length !== 1) return;
  const end = others[0];
  if (start.at === end.at || end.value.length > 160) return;
  const evidence = [start, end].sort((a, b) => a.at - b.at);
  const includeSince = evidence[0].at;
  if (
    evidence.some(
      (r) =>
        !Number.isSafeInteger(r.at) ||
        unsafe.test(r.value) ||
        sensitiveBoundaryInput(r.value) ||
        parseBoundaries(r.value).length,
    )
  )
    return;
  if (
    rows.some(
      (r) =>
        r.at >= includeSince &&
        !evidence.includes(r) &&
        /取消|撤回|作废|更正|说错|记错|改|换|搬|挪|别再|不要|不算|不对|另约|待定|转交|停课|停办|停了|[一二三四五六七八九十两\d][楼层]|其实是|另有|接手/u.test(
          r.value,
        ),
    )
  )
    return;
  const answer = relation.resolve(clean(end.value), key, clean(start.value));
  if (answer) return { answer, evidence, anchors: [relation.topic, key], includeSince };
}
