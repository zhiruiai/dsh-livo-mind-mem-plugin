import type { MemoryEngine } from '../memory/engine.js';
import type { Evidence, MemoryState, Observation } from '../memory/types.js';
import type { ModelRoute, RankedKey, RecallDecision, SemanticConfig, TurnRead } from './types.js';
import { contentWords, offScene, reasoningTask } from '../language/chinese.js';
import {
  consolidateEpisodes,
  resolveConsolidatedState,
  type ConsolidatedState,
} from '../memory/consolidation.js';
import { selectOnlineEvidence } from './online-selector.js';
import { evidencePair } from './evidence-pair.js';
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
  // Short, private lookups can establish a pair locally. This selects raw
  // sources, never an answer. Do not bypass a scoped view or an amendment.
  const pairable =
    allowFact &&
    !scene &&
    !recent?.length &&
    reasoningTask(read.text) &&
    read.speaker === read.subject &&
    read.audience?.length === 1 &&
    read.audience[0] === read.subject &&
    semantic?.observationSearch !== false &&
    !excludedKeys.size &&
    !structured.some((s) => s.mode === 'adapt');
  const pair =
    pairable &&
    evidencePair(
      read.text,
      observations.map((r) => r.value),
    );
  const localPair = (): RecallDecision | null => {
    if (!pair) return null;
    signal?.throwIfAborted();
    const rows = pair.map((i) => observations[i]);
    const visible = live ? engine.listObservations(now()) : observations;
    if (
      !current() ||
      rows.some((r) => !visible.some((v) => v.id === r.id && v.at === r.at && v.value === r.value))
    )
      return null;
    return {
      action: 'explicit',
      reason: 'mind_evidence',
      tentative: true,
      key: rows[0].key,
      value: null,
      evidence: rows.map(({ id, at, value }) => ({ id, at, text: value, sourceForm: 'whole' })),
    };
  };
  // Prefer a scoped pair over a competing match that only mentions the
  // topic. Without such competition leave the usual model decision intact.
  if (pair) {
    const topics = contentWords(read.text);
    if (
      observations.some(
        (r, i) => !pair.includes(i) && topics.some((word) => r.value.includes(word)),
      )
    )
      return localPair();
  }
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
    recent,
    candidates,
    isCurrent: stillEligible,
    maxSelected: 2,
    timeoutMs,
    allowFact,
    behaviorOnly: scene && candidates.some((row) => row.mode === 'adapt'),
  });
  if (!current()) return null;
  if (!proposal) return localPair();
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
      for (const item of hit.support) evidence.set(item.id, { ...item, sourceForm: 'whole' });
    } else if (row.kind === 'observation') {
      if (
        !row.id ||
        proposal.use !== 'explicit' ||
        !sourceIds.has(row.id) ||
        visible.get(row.id)?.value !== row.value
      )
        return null;
      if (!evidence.has(row.id)) evidence.set(row.id, row.evidence[0]);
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
      for (const e of row.evidence)
        if (sourceIds.has(e.id) && !evidence.has(e.id)) evidence.set(e.id, e);
    }
  }
  // The two-option limit applies to selections. A single state may need
  // more than two original utterances to establish its current meaning.
  if (!evidence.size) return null;
  return {
    action: 'explicit',
    reason: 'mind_evidence',
    tentative: true,
    key: proposal.keys[0],
    value: null,
    evidence: [...evidence.values()],
    intent: proposal.intent,
  };
}
