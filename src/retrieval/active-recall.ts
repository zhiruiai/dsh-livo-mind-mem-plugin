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
import {
  conflictsWithEvent,
  namesActor,
  sameEvent,
  selectSources,
  sharedClues,
  distinctLinks,
} from './evidence-pair.js';
import { readerStep } from '../answer/cross-reading.js';
import { rankStates } from './semantic.js';
import { fitsWholeSources } from '../answer/presentation.js';
import { quantityStep } from '../answer/quantity-bridge.js';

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
  fallback?: () => RecallDecision | null;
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

type ReadingOptions = Pick<
  ActiveRecallOptions,
  'engine' | 'read' | 'live' | 'signal' | 'revision' | 'semantic'
>;
export function localReading(options: ReadingOptions, extended: boolean) {
  return prepareReading(options, extended)?.local;
}

export async function archiveReading(options: ReadingOptions, extended: boolean) {
  const pending = prepareReading(options, extended);
  return pending?.rank ? pending.rank() : pending?.local;
}

// Compare near neighbours within one authorized pool. An uncommon object
// or role in the leading source can connect another account to the question.
// Preserve close alternatives instead of breaking a tie in favour of recency.
function neighbours(text: string, rows: Observation[], ranked: RankedKey[], local: string[]) {
  if (ranked.length < 2 || ranked[0].score === ranked.at(-1)?.score) return;
  const values = new Map(rows.map((r) => [r.key, r.value]));
  const best = ranked[0];
  const anchor = values.get(best.key)!;
  const bridges = sharedClues(anchor, text);
  const identity = reasoningTask(text) === 'identity';
  const related = identity
    ? distinctLinks(
        bridges,
        rows.filter((r) => r.key !== best.key).map((r) => r.value),
      )
    : undefined;
  if (best.score < 0.5) return;
  // An explicit alias can give a roster a place even when it shares
  // no event terms. An indirect clue can only promote a nearby match.
  const ordered = ranked
    .slice(1)
    .flatMap(({ key, score: raw }) => {
      const value = values.get(key)!;
      const alias = identity && namesActor(anchor, value);
      const unique = related?.has(value);
      const floor = alias ? 0.35 : unique ? 0.5 : Math.max(0.5, best.score - 0.25);
      if (raw < floor) return [];
      const links = bridges.filter((w) => value.includes(w)).length;
      const bonus = Math.min(2, links) * 0.05 + (unique ? 0.1 : 0);
      return [{ key, raw, score: alias ? best.score : raw + bonus }];
    })
    .sort((a, b) => b.score - a.score);
  if (!ordered.length) return;
  const keep = [ordered[0]];
  for (const next of ordered.slice(1, 3)) {
    // Matching a role boosts order but must not manufacture a gap in
    // the underlying similarity (e.g. two tariffs and one usage record).
    const previous = keep.at(-1)!;
    if (previous.score - next.score > 0.1 && previous.raw - next.raw > 0.1) break;
    // A lower-ranked extra from a different event must not invalidate
    // an otherwise coherent set. Keep conflicts among local sources
    // intact for the final event check.
    if (
      !local.includes(next.key) &&
      !sameEvent([anchor, ...keep.map((r) => values.get(r.key)!), values.get(next.key)!])
    )
      break;
    keep.push(next);
  }
  if (ordered[3] && keep.length === 3 && ordered[2].score === ordered[3].score) return;
  return new Set([best.key, ...keep.map((r) => r.key)]);
}

// Admission is identical for lexical and semantic selection. A partial group
// must never survive a change of visibility, a deletion or a budget failure.
function prepareReading(
  { engine, read, live, signal, revision, semantic }: ReadingOptions,
  extended: boolean,
) {
  if (
    read.subject !== read.speaker ||
    read.audience?.length !== 1 ||
    read.audience[0] !== read.subject
  )
    return;
  read = { ...read, audience: [read.subject] };
  const now = () => (live ? { ...read, at: Date.now() } : read);
  const observations = engine.listObservations(now());
  const values = observations.map((r) => r.value);
  const kind = reasoningTask(read.text);
  // A scheduled correction can become visible without another write.
  const current = () => {
    const visible = engine.listObservations(now());
    return (
      revision === engine.revision() &&
      visible.length === observations.length &&
      visible.every(
        (r, i) =>
          r.id === observations[i].id &&
          r.at === observations[i].at &&
          r.value === observations[i].value,
      )
    );
  };
  const veto = { direct: true, resolve: () => null };
  const choice = (ids: number[]) => {
    const rows = ids.map((i) => observations[i]);
    // A partial group can imply a false balance. Block later passage and
    // selector fallbacks from silently narrowing this known set.
    const quotes = rows.map((r) => r.value);
    if (!fitsWholeSources(quotes)) return veto;
    const hint =
      rows.length > 2
        ? (readerStep(read.text) ??
          (kind === 'quantity'
            ? quantityStep(read.text, quotes)
            : kind === 'identity'
              ? '先确认动作和分工，再核对姓名。'
              : '') + '只用同一事件，无法确定就答不知道。默认用一两句。')
        : '';
    const topics = contentWords(read.text);
    const direct =
      (extended && observations.length > 12) ||
      ids.length > 2 ||
      observations.some(
        (r, i) => !ids.includes(i) && topics.some((word) => r.value.includes(word)),
      );
    const resolve = (): RecallDecision | null => {
      signal?.throwIfAborted();
      if (!current()) return null;
      return {
        action: 'explicit',
        reason: 'mind_evidence',
        tentative: true,
        key: rows[0].key,
        value: null,
        ...(hint && { intent: hint }),
        evidence: rows.map(({ id, at, value }) => ({ id, at, text: value, sourceForm: 'whole' })),
      };
    };
    return { direct, resolve };
  };
  const ids = selectSources(read.text, values, extended);
  if (ids && !ids.length) return { local: veto };
  const local = ids && choice(ids);
  if (!extended || !semantic?.model || observations.length <= 12 || local === veto)
    return { local };
  // Keep a complete local inventory history together. Ranking a subset
  // could silently discard one of several movements of the same stock.
  const group = ids && ids.length > 2;
  if (group && kind === 'quantity' && !/多少钱|多少元|价格|花了多少/u.test(read.text))
    return { local };
  const candidates = selectSources(read.text, values, true, 'rank');
  if (candidates && !candidates.length) return { local: veto };
  if (
    !candidates ||
    candidates.length < 2 ||
    (ids?.length === 2 && candidates.every((i) => ids.includes(i)))
  )
    return { local };
  const rank = async () => {
    const states = candidates.map((i) => observations[i]);
    const ranked = await rankStates({ states, text: read.text, config: semantic, signal });
    signal?.throwIfAborted();
    if (!current()) return veto;
    const keys =
      ranked && neighbours(read.text, states, ranked, ids?.map((i) => observations[i].key) ?? []);
    if (!keys) return local;
    const kept = candidates.filter((i) => keys.has(observations[i].key));
    // A smaller subset of the same competing assignments cannot prove
    // which person performed the action. Keep the alternatives together.
    if (group && kind === 'identity' && kept.every((i) => ids.includes(i))) return local;
    return sameEvent(kept.map((i) => values[i])) ? choice(kept) : local;
  };
  return { local, rank };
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
  fallback,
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
    recent,
    candidates,
    isCurrent: stillEligible,
    maxSelected: 2,
    timeoutMs,
    allowFact,
    behaviorOnly: scene && candidates.some((row) => row.mode === 'adapt'),
  });
  if (!current()) return null;
  if (!proposal) return fallback?.() ?? null;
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
      if (conflictsWithEvent(read.text, row.value)) return skip;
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
