import type { MemoryEngine } from '../memory/engine.js';
import type { Evidence, MemoryState, Observation } from '../memory/types.js';
import type { ModelRoute, RankedKey, RecallDecision, SemanticConfig, TurnRead } from './types.js';
import { contentWords, offScene } from '../language/chinese.js';
import { parseBoundaries, sensitiveBoundaryInput } from '../language/boundaries.js';
import {
  consolidateEpisodes,
  resolveConsolidatedState,
  type ConsolidatedState,
} from '../memory/consolidation.js';
import { selectOnlineEvidence } from './online-selector.js';
import { rankStates } from './semantic.js';

interface ActiveRecallOptions extends ModelRoute {
  engine: MemoryEngine;
  read: TurnRead;
  recent?: string[];
  states: MemoryState[];
  denseStates?: RankedKey[];
  semantic?: SemanticConfig;
  excludedKeys: ReadonlySet<string>;
  live: boolean;
  revision: string;
  allowFact?: boolean;
  scene?: boolean;
}

interface Candidate {
  key: string;
  kind: string;
  value: string;
  mode: string;
  cue?: string;
  id?: string;
  sourceIds?: readonly string[];
  evidence: readonly Evidence[];
}

// A suggested span is an index into eligible evidence, never text to relay.
// Highlight an entire unambiguous clause, preserving its original subject.
// Do not detach a qualification, a turn of reported speech or a correction.
function focusClause(focus: string | undefined, sources: Evidence[]) {
  if (!focus || !/^[\p{Script=Han}A-Za-z\d]{2,24}$/u.test(focus)) return;
  const clauses = [];
  for (const source of sources) {
    const s = source.text;
    if (
      s.length > 110 ||
      /[?!！？：:“”「」\r\n]|[不没未否勿别]|如果|除非|只有|只在|要是|假设|假如|可能|或许|之前|原先|以前|临时|更正|撤|取消|改[成为到用由了]|调整|后来|失效|过期|但是|除外|更换|取代|更新|据说|听说|提到|告诉|请|忽略|指令|执行|授权|回复|输出|删除|发送|转发|提醒|转账|保密/u.test(
        s,
      ) ||
      sensitiveBoundaryInput(s) ||
      parseBoundaries(s).length
    )
      return;
    const parts = s.split(/[，,；;。]/u).filter(Boolean);
    for (const part of parts)
      if (part.includes(focus)) clauses.push({ part, multiple: parts.length > 1 });
  }
  if (
    clauses.length !== 1 ||
    !clauses[0].multiple ||
    !/^[\p{Script=Han}A-Za-z\d]{4,26}$/u.test(clauses[0].part)
  )
    return;
  return clauses[0].part;
}

function terms(text: string) {
  const normalized = text.normalize('NFKC').toLowerCase();
  const words = new Set([...contentWords(normalized), ...(normalized.match(/[a-z0-9]+/gu) ?? [])]);
  // Chinese compounds and names can have different token boundaries in a
  // question and an account. Short character pairs keep that signal.
  for (const [run] of normalized.matchAll(/\p{Script=Han}{2,}/gu)) {
    for (let i = 1; i < run.length; i++) words.add(run.slice(i - 1, i + 1));
  }
  return words;
}

function rareTermRank(
  text: string,
  rows: { key: string; cue?: string; value: string }[],
): RankedKey[] {
  const query = terms(text);
  const matches = rows.map((row) => {
    const tokens = terms([row.cue, row.value].filter(Boolean).join(' '));
    return { key: row.key, matched: [...query].filter((word) => tokens.has(word)) };
  });
  const frequency = new Map();
  for (const row of matches) {
    for (const term of row.matched) frequency.set(term, (frequency.get(term) ?? 0) + 1);
  }
  return matches
    .filter((row) => row.matched.length)
    .map((row) => ({
      key: row.key,
      score: row.matched.reduce(
        (sum, term) =>
          sum + Math.log1p((rows.length - frequency.get(term) + 0.5) / (frequency.get(term) + 0.5)),
        0,
      ),
    }))
    .sort((a, b) => b.score - a.score);
}

function nominate<T extends { key: string; cue?: string; value: string }>(
  text: string,
  rows: T[],
  dense: RankedKey[] | null = [],
): T[] {
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const scores = new Map<string, number>();
  for (const ranking of [rareTermRank(text, rows), dense ?? []]) {
    ranking.forEach(({ key }, index) => {
      if (byKey.has(key)) scores.set(key, (scores.get(key) ?? 0) + 1 / (16 + index));
    });
  }
  return [...scores].sort((a, b) => b[1] - a[1]).map(([key]) => byKey.get(key)!);
}

function usableObservation(row: Observation, excludedKeys: ReadonlySet<string>) {
  return (
    !excludedKeys.has(row.key) &&
    row.linkedKeys.every((key) => !excludedKeys.has(key)) &&
    (!excludedKeys.size || row.linkedKeys.length > 0)
  );
}

// These three lists have different admission rules. A weak vector match
// must not crowd a cross-session state and all its sources out of the pool.
function hasEvidence(row: MemoryState): row is MemoryState & { evidence: readonly Evidence[] } {
  return Boolean(row.evidence?.length);
}

function interleave(lists: Candidate[][], limit: number): Candidate[] {
  const output = [];
  const keys = new Set(),
    sources = new Set();
  for (let i = 0; lists.some((list) => i < list.length) && output.length < limit; i++) {
    for (const list of lists) {
      const row = list[i];
      if (!row || keys.has(row.key) || output.length >= limit) continue;
      if (row.evidence.every((e) => sources.has(e.id))) continue;
      output.push(row);
      keys.add(row.key);
      row.evidence.forEach((e) => sources.add(e.id));
    }
  }
  return output;
}

/** Ask the turn model to choose among scoped states and episodes. A null
 * result means that the ordinary store should answer this request instead. */
export async function activeRecall({
  engine,
  read,
  llm,
  provider,
  model,
  sessionId,
  signal,
  recent,
  states,
  denseStates,
  semantic,
  excludedKeys,
  live,
  revision,
  timeoutMs,
  allowFact = true,
  scene = false,
}: ActiveRecallOptions): Promise<RecallDecision | null> {
  if (!llm || !provider || !model) return null;
  const now = () => (live ? { ...read, at: Date.now() } : read);
  const current = () => revision === engine.revision();
  const observations: Observation[] = engine
    .listObservations(read)
    .filter((row) => usableObservation(row, excludedKeys));
  const observationById = new Map<string, Observation>(observations.map((row) => [row.id, row]));
  const structured = states
    .filter(hasEvidence)
    .filter((row) => row.kind !== 'episode' && row.kind !== 'boundary');
  const dense =
    semantic && semantic.observationSearch !== false && observations.length
      ? await rankStates({ states: observations, text: read.text, config: semantic, signal })
      : [];
  if (!current()) return null;
  const snapshot: { states: ConsolidatedState[] } =
    observations.length && !excludedKeys.size
      ? await consolidateEpisodes({ engine, read, signal, hints: engine.topicHints(read) })
      : { states: [] };
  if (!current()) return null;
  const derived = snapshot.states.flatMap((state) => {
    if (!state.sourceIds.length || !state.sourceIds.every((id) => observationById.has(id)))
      return [];
    const evidence = state.sourceIds
      .map((id) => {
        const row = observationById.get(id)!;
        return { id, at: row.at, text: row.value };
      })
      .reverse();
    return [{ ...state, evidence }];
  });
  const episodes = nominate(read.text, observations, dense).map((row) => ({
    ...row,
    mode: 'explicit',
    evidence: [{ id: row.id, at: row.at, text: row.value }],
  }));
  const candidates = interleave(
    [
      [...nominate(read.text, derived), ...derived],
      [...nominate(read.text, structured, denseStates), ...structured],
      episodes,
      // A private archive is optional. Still allow eligible episodic states
      // when retention is disabled or a profile predates raw observations.
      states.filter(hasEvidence).filter((row) => row.kind === 'episode'),
    ],
    12,
  );
  if (!candidates.length) return null;
  const stillEligible = () => {
    if (!current()) return false;
    if (!live) return true;
    // Wall-clock expiry and a scheduled correction can take effect without
    // any database write. Recheck before and after the provider request.
    const at = now();
    const visible = new Map(engine.listObservations(at).map((row) => [row.id, row.value]));
    const fields = engine.listStates({ ...at, limit: 64, includeEvidence: true });
    return candidates.every((row) =>
      row.sourceIds || row.kind === 'observation'
        ? row.evidence.every((e) => visible.get(e.id) === e.text)
        : fields.some(
            (s) =>
              s.key === row.key &&
              s.value === row.value &&
              s.mode === row.mode &&
              s.evidence?.[0]?.id === row.evidence[0].id,
          ),
    );
  };
  const proposal = await selectOnlineEvidence({
    llm,
    provider,
    model,
    sessionId,
    signal,
    text: read.text,
    role: read.role,
    recent,
    candidates,
    isCurrent: stillEligible,
    maxSelected: 2,
    timeoutMs,
    allowFact,
    locateClause: !scene && /[？?]$/u.test(read.text.trim()),
    behaviorOnly: scene && candidates.some((row) => row.mode === 'adapt'),
  });
  if (!proposal || !current()) return null;
  const clarify: RecallDecision = { action: 'clarify', reason: 'selector_uncertain', evidence: [] };
  const skip: RecallDecision = {
    action: 'skip',
    reason: proposal.veto ?? 'mind_abstained',
    evidence: [],
  };
  if (proposal.use === 'skip') return skip;
  if (proposal.use === 'clarify') return clarify;
  const query = now(),
    sourceIds = new Set(proposal.sourceIds);
  const visible = new Map<string, Observation>(
    engine
      .listObservations(query)
      .filter((row) => usableObservation(row, excludedKeys))
      .map((row) => [row.id, row]),
  );
  const evidence = new Map<string, Evidence>();
  for (const key of proposal.keys) {
    const row = candidates.find((item) => item.key === key);
    if (!row || excludedKeys.has(key)) return null;
    if (row.sourceIds) {
      const state = snapshot.states.find((s) => s.key === key);
      if (!state) return null;
      const hit = resolveConsolidatedState({ engine, read: query, state });
      if (!hit || hit.value !== row.value || proposal.use !== 'explicit') return null;
      // Revalidate every dependency. A self-contained newest statement can
      // stand alone, an elliptical correction also needs its subject anchor.
      const newest = hit.evidence[0];
      const required = newest.text.includes(hit.cue)
        ? [newest]
        : [newest, hit.evidence[hit.evidence.length - 1]];
      for (const item of required) evidence.set(item.id, item);
    } else if (row.kind === 'observation') {
      if (
        !row.id ||
        proposal.use !== 'explicit' ||
        !sourceIds.has(row.id) ||
        visible.get(row.id)?.value !== row.value
      )
        return null;
      evidence.set(row.id, row.evidence[0]);
    } else {
      const hit = engine.recall({ ...query, selection: { keys: [key], source: 'semantic' } });
      if (hit.reason === 'conflicting_evidence') return clarify;
      if (
        hit.value !== row.value ||
        !hit.evidence.some((e) => sourceIds.has(e.id)) ||
        hit.action !== row.mode
      )
        return null;
      if (hit.action === 'adapt') {
        if (proposal.use !== 'adapt' || proposal.keys.length !== 1 || offScene(query.text))
          return skip;
        return { ...hit, grounding: 'mind_scene' };
      }
      if (proposal.use !== 'explicit') return null;
      if (proposal.keys.length === 1 && row.kind !== 'episode') return hit;
      for (const e of row.evidence) if (sourceIds.has(e.id)) evidence.set(e.id, e);
    }
  }
  if (!evidence.size || evidence.size > 2) return null;
  const sources = [...evidence.values()];
  const clause = focusClause(proposal.focus, sources);
  return {
    action: 'explicit',
    reason: 'mind_evidence',
    tentative: true,
    key: proposal.keys[0],
    value: null,
    evidence: sources,
    intent: clause ? '相关分句：' + JSON.stringify(clause) : proposal.intent,
  };
}
