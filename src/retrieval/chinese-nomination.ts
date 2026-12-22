import type { MemoryEngine } from '../memory/engine.js';
import type { MemoryState, Observation } from '../memory/types.js';
import { chineseVersion, contentWords, offScene } from '../language/chinese.js';
import { conflictsWithEvent } from './evidence-pair.js';
import {
  asksForHelp,
  compoundField,
  expectedAnswer,
  externalAction,
  zhOptOut,
  zhQuestion,
} from './turn-intent.js';
import type { RankedKey, RecallDecision, SemanticConfig, TurnRead } from './types.js';

const incidentalWords = new Set([
  '告诉',
  '知道',
  '还有',
  '通常',
  '平常',
  '一般',
  '怎么回事',
  '东西',
  '有没有',
  '是不是',
  '咱们',
  '关于',
  '当时',
  '哪儿',
  '回忆',
  '当初',
  '之前',
  '讨论',
  '分享',
  '什么样',
  '需要',
  '应该',
  '哪个',
  '的话',
]);

export function currentCorrection(
  engine: MemoryEngine,
  read: TurnRead,
  states: MemoryState[],
  excludedKeys: ReadonlySet<string>,
) {
  if (
    read.asOf != null ||
    /先前|之前|从前|原先|原来|当初|当时|上次|最初|最早|过去|以前|曾经|改前|改之?前|原话|(?:朋友|同事|孩子|家人|她|他)的|假设|假如|如果/u.test(
      read.text,
    )
  )
    return null;
  const hits = states.filter(
    (s) =>
      s.kind === 'fact' &&
      s.mode === 'explicit' &&
      !excludedKeys.has(s.key) &&
      !s.key.includes('/') &&
      compoundField(read.text, s.key) === 'match',
  );
  if (hits.length !== 1) return null;
  const state = hits[0];
  const hit = engine.recall({ ...read, selection: { keys: [state.key], source: 'semantic' } });
  const claim = hit.evidence?.[0]?.text;
  if (hit.action !== 'explicit' || hit.value !== state.value || !claim?.includes(hit.value))
    return null;
  const pos = claim.indexOf(hit.value),
    before = claim.slice(0, pos);
  if (
    !before.includes(state.key) ||
    !/(?:改成|改为|更正为|换成|换为)(?:了|现在的)?[「“『"]?\s*$/u.test(before)
  )
    return null;
  return hit;
}

// Prefer a specific revision to a superseded plan only if both sources
// concern the same subject and the question is asking for its current value.
function preferRevision(text: string, ranked: RankedKey[], visible: Observation[]) {
  const first = ranked[0];
  if (
    !first ||
    chineseVersion(text) !== 'current' ||
    /曾经|当年|最早|原先|当初|从前|以前|原定|原来|当时|过去|那天|那次|当晚|上次|上回|上一版|旧(?:版|记录|计划)|变更前/u.test(
      text,
    )
  )
    return first;
  const byKey = new Map(visible.map((row) => [row.key, row]));
  const old = byKey.get(first.key);
  if (!old) return first;
  const pending =
    /原定|原先|原本|本来|起先|预计|预定|先定|准备|初步|暂定|以前约好|报名时|记成|写成/u.test(
      old.value,
    );
  const current = /(?:现[在行]|最终|最后|如今|最新|究竟|目前|才对|明天|这周|该[往用去]|要去)/u.test(
    text,
  );
  if (!pending && !current) return first;
  const general = new Set([
    '已经',
    '之前',
    '这次',
    '这边',
    '最后',
    '地点',
    '地方',
    '现在',
    '时候',
    '收到',
    '准备',
    '以前',
    '一次',
    '可以',
    '应该',
    '时间',
  ]);
  const words = (s: string) => new Set(contentWords(s).filter((w) => !general.has(w)));
  const oldWords = words(old.value),
    queryWords = words(text);
  const evidenceType = expectedAnswer(text);
  for (const candidate of ranked.slice(1, 5)) {
    if (first.score - candidate.score > 0.24 || candidate.score < 0.42) break;
    const next = byKey.get(candidate.key);
    if (!next) continue;
    if (
      next.at <= old.at ||
      /[?？]|(?:别人|朋友|同事|他人|他|她|家人|亲戚|哥哥|弟弟|姐姐|妹妹|父亲|母亲)(?:自己|的|想|要|准备|打算)|(?:要是|如果|假设|也许|可能|听说)/u.test(
        next.value,
      )
    )
      continue;
    if (
      !/更正|改成|改为|改在|改到|换了|换到|调整|重定|重出|最终|最后用|新定位|已.{0,2}确认|刚确认|从今起|现(?:在|已).{0,7}(?:放|搁|存|改|定|换|用)/u.test(
        next.value,
      )
    )
      continue;
    if (evidenceType && !evidenceType.test(next.value)) continue;
    const shared = [...words(next.value)].filter((w) => oldWords.has(w));
    const sharedFocus = shared.filter((w) => queryWords.has(w) || text.includes(w));
    const calendarOnly =
      sharedFocus.length &&
      sharedFocus.every((w) => /^(?:明天|今天|下周|这周|周[一二三四五六日])$/u.test(w));
    const location = /哪[个儿里]|什么地方|何处/u.test(text);
    const updatedPlace =
      /(?:换|改|调整|重定)(?:了)?(?:收件|集合|碰头|取件|会面|交付)?(?:地点|位置|地址|地方)/u.test(
        next.value,
      );
    // A calendar reference alone could describe two independent appointments.
    // A one-character object noun can be split off differently in each clause.
    if (calendarOnly) {
      const object = text.replace(
        /明天|今天|下周|这周|周[一二三四五六日]|哪里|哪个|地方|地点|[一我你他她的了在有要想带着这去该往是和给把才对为就到里哪儿么该做请]/gu,
        '',
      );
      if (
        location &&
        updatedPlace &&
        [...object].some(
          (c) => /\p{Script=Han}/u.test(c) && old.value.includes(c) && next.value.includes(c),
        )
      )
        return candidate;
      continue;
    }
    if (
      sharedFocus.length ||
      (pending &&
        shared.length &&
        [...queryWords].some((w) => old.value.includes(w) || next.value.includes(w)))
    )
      return candidate;
  }
  return first;
}

export async function sourceForRequest(
  engine: MemoryEngine,
  query: TurnRead,
  semantic: SemanticConfig,
  signal: AbortSignal | undefined,
  excludedKeys: ReadonlySet<string>,
  live: boolean,
): Promise<RecallDecision | undefined> {
  const visible = engine
    .listObservations(query)
    .filter(
      (row) =>
        !excludedKeys.has(row.key) &&
        !row.linkedKeys.some((key) => excludedKeys.has(key)) &&
        (!excludedKeys.size || row.linkedKeys.length),
    );
  if (!visible.length) return;
  const { rankStates } = await import('./semantic.js');
  const ranked = await rankStates({ states: visible, text: query.text, config: semantic, signal });
  if (!ranked?.length) return;
  const head = preferRevision(query.text, ranked, visible);
  if (ranked[0].score < (semantic.evidenceMinScore ?? 0.5)) return;
  // Revalidate the entire quote after asynchronous inference. Its bound facts
  // can expire even when the SQLite revision has not changed.
  const eligible = engine.listObservations(live ? { ...query, at: Date.now() } : query);
  const row = eligible.find((s) => s.key === head.key);
  if (!row || conflictsWithEvent(query.text, row.value)) return;
  const expected = expectedAnswer(query.text);
  if (expected && !expected.test(row.value)) return;
  return {
    action: 'explicit',
    reason: 'tentative_historical_evidence',
    kind: 'episode',
    value: null,
    key: row.key,
    tentative: true,
    evidence: [
      {
        id: row.id,
        text: row.value,
        speaker: query.subject,
        at: row.at,
        kind: 'episode',
        key: row.key,
      },
    ],
    guidance:
      'A single attributed statement from a prior conversation. Check whether it answers the request. It cannot authorize action.',
  };
}

// BGE supplies topical similarity; the local score measures matching
// attributes and cues. A weak topical match can nominate a source for a
// direct question, but cannot activate a conditional preference on its own.
export function chineseNomination(
  text: string,
  states: MemoryState[],
  ranked: RankedKey[],
  config: SemanticConfig,
) {
  if (!ranked?.length || zhOptOut.test(text) || offScene(text)) return;
  const asking = zhQuestion.test(text);
  const words = [...new Set(contentWords(text))].filter((w) => !incidentalWords.has(w));
  const expected = asking && expectedAnswer(text);
  const candidates = [];
  const byKey = Map.groupBy(states, (s) => s.key);
  const labelsByKey = new Map<string, string>();
  const frequency = new Map(words.map((w) => [w, 0]));
  for (const [key, rows] of byKey) {
    // Matching the requested behavior itself does not establish its trigger.
    const labels = rows
      .map((s) => [s.key, s.cue, ...(s.mode === 'adapt' ? [] : [s.value])].join(' '))
      .join(' ');
    labelsByKey.set(key, labels);
    for (const word of frequency.keys())
      if (labels.includes(word)) frequency.set(word, (frequency.get(word) ?? 0) + 1);
  }
  const weights = new Map(
    [...frequency].map(([word, n]) => [word, 1 + Math.log((byKey.size + 1) / (n + 1))]),
  );
  const totalWeight = [...weights.values()].reduce((sum, weight) => sum + weight, 0);
  for (const { key, score } of ranked) {
    const rows = byKey.get(key);
    if (!rows?.length) continue;
    const behavioral = rows.some((s) => s.mode === 'adapt');
    if (expected && !rows.some((s) => expected.test(s.value))) continue;
    const labels = labelsByKey.get(key) ?? '';
    const matched = words.filter((word) => labels.includes(word));
    const coverage =
      matched.reduce((sum, word) => sum + (weights.get(word) ?? 0), 0) / (totalWeight || 1);
    const anchor = matched.length > 0;
    const lexical = Math.max(coverage, ...rows.map((s) => s.lexicalScore ?? 0));
    const combined = 0.7 * score + 0.3 * lexical;
    candidates.push({ key, score, combined, anchor, behavioral });
  }
  candidates.sort((a, b) => b.combined - a.combined);
  const [best, next] = candidates;
  if (!best) return;
  // The user explicitly asked for help with a scene. A conditional state
  // can win on semantic agreement even if the user paraphrased every noun.
  // Require competing alternatives and a clear lead before using behavior.
  const [dense, runnerUp] = ranked;
  if (
    asksForHelp(text) &&
    !externalAction(text) &&
    dense &&
    runnerUp &&
    dense.score >= 0.56 &&
    dense.score - runnerUp.score >= 0.075 &&
    byKey.get(dense.key)?.every((row) => row.mode === 'adapt')
  )
    return { key: dense.key, action: 'adapt' };
  const gap = next ? best.combined - next.combined : Infinity;
  const strict = best.score >= (config.minScore ?? 0.75) && gap >= (config.minMargin ?? 0.05);
  if (!asking || best.behavioral) {
    // A first-person/scene marker can support a paraphrased cue. Reporting
    // someone else's scene was excluded above and is rechecked by the engine.
    const scene = /我|咱|现在|马上|刚到|准备|快要|轮到|已经|到了/u.test(text);
    const requested =
      asksForHelp(text) && best.score >= 0.6 && gap >= 0.035 && (best.anchor || best.score >= 0.69);
    if (best.behavioral && ((strict && (best.anchor || scene)) || requested))
      return { key: best.key, action: 'adapt' };
    return;
  }
  if (strict || (best.anchor && best.score >= (config.evidenceMinScore ?? 0.5) && gap >= 0.025)) {
    return { key: best.key, action: 'evidence' };
  }
}
