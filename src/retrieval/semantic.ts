import type { MemoryEngine } from '../memory/engine.js';
import type { RankedKey, SemanticConfig } from './types.js';
import { createHash } from 'node:crypto';
import { stateOrigin } from '../memory/engine.js';
import { vectorViews } from '../memory/observation-vectors.js';
import { personalRecord, recordIndex } from '../language/personal-record.js';

interface EmbeddingInput {
  id?: string;
  dialogue?: boolean;
  key: string;
  value: string;
  kind: string;
  cue?: string;
  mode?: string;
}

interface CacheScope {
  engine: MemoryEngine;
  revision: string;
  role: string;
  subject: string;
  audience: readonly string[];
}

interface VectorCache {
  epoch: string;
  revision: string;
  vectors: Map<string, Float32Array>;
}

const caches = new WeakMap<MemoryEngine, VectorCache>();
const cacheLimit = 4096;
export const dialogueQuoteLimit = 2;
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const bounded = (n: number | undefined, fallback: number, max: number) =>
  typeof n === 'number' && Number.isSafeInteger(n) ? Math.max(1, Math.min(max, n)) : fallback;

function endpoint(config: SemanticConfig) {
  if (!config?.url || typeof config.model !== 'string' || !config.model.trim()) return null;
  const url = new URL(config.url);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
  const path = url.pathname.replace(/\/+$/u, '');
  url.pathname = path.endsWith('/embeddings') ? path : path + '/embeddings';
  return url;
}

function cacheFor(owner: MemoryEngine, revision: string, docs: { fingerprint: string }[]) {
  const epoch = owner.embeddingEpoch();
  let cache = caches.get(owner);
  if (!cache || cache.epoch !== epoch) {
    cache = { epoch, revision, vectors: new Map() };
    caches.set(owner, cache);
  } else if (cache.revision !== revision) {
    // A normal admission can append, replace, or expire a source. Carry
    // forward only exact content in the *new* independently authorized view.
    const visible = new Set(docs.map((doc) => doc.fingerprint));
    for (const key of cache.vectors.keys()) if (!visible.has(key)) cache.vectors.delete(key);
    cache.revision = revision;
  }
  return cache.vectors;
}

function unitVector(raw: unknown): Float32Array | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > 8192 || !raw.every(Number.isFinite))
    return null;
  const length = Math.hypot(...raw);
  return length && Number.isFinite(length) ? Float32Array.from(raw, (x) => x / length) : null;
}

async function embed(
  url: URL,
  model: string,
  token: string | undefined,
  inputs: string[],
  signal: AbortSignal,
): Promise<Float32Array[] | null> {
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: 'Bearer ' + token }),
    },
    body: JSON.stringify({ model, input: inputs }),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    return null;
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 8 * 1024 * 1024) return null;
    chunks.push(chunk);
  }
  const { data } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!Array.isArray(data) || data.length !== inputs.length) return null;
  const ordered = new Array<Float32Array>(data.length);
  for (const item of data) {
    if (
      !Number.isInteger(item?.index) ||
      item.index < 0 ||
      item.index >= ordered.length ||
      ordered[item.index]
    )
      return null;
    const vec = unitVector(item.embedding);
    if (!vec) return null;
    ordered[item.index] = vec;
  }
  return ordered;
}

function cosine(a: Float32Array, b: Float32Array) {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return Math.max(-1, Math.min(1, dot));
}

/**
 * Rank one bounded snapshot from MemoryEngine.listStates. Each state object
 * carries an out-of-band origin. Refuse mixed scopes, stale snapshots and
 * unmarked inputs before sending any state to the configured provider.
 */
export async function rankStates({
  states,
  dialogueQuotes,
  connect,
  isCurrent,
  text,
  config,
  signal,
  cacheScope,
}: {
  states: EmbeddingInput[];
  dialogueQuotes?: ReadonlyMap<string, string>;
  /** Optional time-sensitive visibility guard, including index cache misses. */
  isCurrent?: () => boolean;
  /** Synchronous, internal scoring of pairs from this authorized batch only. */
  connect?: (ranked: RankedKey[], similarity: (left: string, right: string) => number) => void;
  text: string;
  config?: SemanticConfig;
  signal?: AbortSignal;
  cacheScope?: CacheScope;
}): Promise<RankedKey[] | null> {
  signal?.throwIfAborted();
  try {
    if (!config?.model) return null;
    const url = endpoint(config);
    if (!url || typeof text !== 'string' || !text.trim() || !Array.isArray(states)) return null;
    const token = config.apiKeyEnv ? process.env[config.apiKeyEnv] : undefined;
    if (config.apiKeyEnv && !token) return null;
    const observations = states[0]?.kind === 'observation';
    const batch = observations ? states : states.slice(0, bounded(config.maxStates, 64, 64));
    if (!batch.length) return [];
    const origin = stateOrigin(batch[0]);
    if (
      !origin ||
      batch.some(
        (row) => stateOrigin(row) !== origin || (row.kind === 'observation') !== observations,
      )
    )
      return null;
    if (
      cacheScope &&
      (cacheScope.engine !== origin.engine ||
        cacheScope.revision !== origin.revision ||
        hash([cacheScope.role, cacheScope.subject, [...new Set(cacheScope.audience)].sort()]) !==
          origin.namespace)
    )
      return null;
    const current = () =>
      origin.engine.revision() === origin.revision && (!isCurrent || isCurrent());
    if (!current()) return null;
    const scope = [
      origin.namespace,
      url.href,
      config.model,
      config.apiKeyEnv ?? '',
      token ? hash(token) : '',
    ];
    let remaining = Math.min(dialogueQuoteLimit, cacheLimit - batch.length);
    const docs = batch.flatMap((state) => {
      const label = state.kind === 'episode' ? '' : state.key.slice(0, 160);
      const calendar = observations && personalRecord(state.value);
      const content =
        state.kind === 'situation'
          ? config.cueOnly
            ? (state.cue ?? '')
            : [state.value, state.cue].filter(Boolean).join('。')
          : calendar
            ? recordIndex(calendar)
            : observations
              ? state.value
              : state.mode === 'adapt' && /\p{Script=Han}/u.test(state.cue ?? '')
                ? `当${state.cue}时，${state.value}`
                : [label, (state.cue ?? '').slice(0, 240), state.value.slice(0, 500)]
                    .filter(Boolean)
                    .join('\n');
      const doc = (value: string, excerpt = false) => ({
        id: observations && !excerpt ? state.id : undefined,
        key: state.key,
        excerpt,
        content: value,
        fingerprint: hash([...scope, value]),
      });
      // Score both views under one source key. Only a literal excerpt of
      // this authenticated transcript may be submitted alongside its text.
      const quote =
        remaining > 0 && observations && state.dialogue && dialogueQuotes?.get(state.key);
      if (typeof quote !== 'string' || !quote || quote.length > 160 || !state.value.includes(quote))
        return [doc(content)];
      remaining--;
      return [doc(content), doc(quote, true)];
    });
    const cache = cacheFor(origin.engine, origin.revision, docs);
    const index =
      observations && config.persistObservations === true
        ? vectorViews.get(origin)?.(docs.filter((doc) => !cache.has(doc.fingerprint)))
        : undefined;
    const missing = new Map<string, string>();
    for (const doc of docs)
      if (!cache.has(doc.fingerprint) && !index?.hits.has(doc.fingerprint))
        missing.set(doc.fingerprint, doc.content);
    const deadline = AbortSignal.timeout(bounded(config.timeoutMs, 6000, 30000));
    const active = signal ? AbortSignal.any([signal, deadline]) : deadline;
    const fresh = new Map<string, Float32Array>();
    const fetches: [string | null, string][] = [[null, text.slice(0, 2000)], ...missing];
    let query: Float32Array | undefined;
    for (let start = 0; start < fetches.length; ) {
      if (!current()) return null;
      // Dynamic quantization can shift a query across the evidence floor
      // when its batch neighbours disappear on a cache hit. Give the query
      // the same batch shape on first use and after reopening the index.
      const chunk = fetches.slice(start, index && start === 0 ? 1 : start + 64);
      const vectors = await embed(
        url,
        config.model,
        token,
        chunk.map(([, content]) => content),
        active,
      );
      if (!vectors || !current()) return null;
      start += chunk.length;
      for (const [i, [key]] of chunk.entries()) {
        if (key === null) query = vectors[i];
        else fresh.set(key, vectors[i]);
      }
      // An encoder can change dimensions without changing its model name.
      if (start === chunk.length && index?.hits.size && query)
        for (const { fingerprint, content } of docs) {
          const hit = index.hits.get(fingerprint);
          if (hit && hit.length !== query.length) {
            index.hits.delete(fingerprint);
            fetches.push([fingerprint, content]);
          }
        }
    }
    if (!query) return null;
    const ranked = new Map<string, number>();
    const links = observations && connect ? new Map<string, Float32Array>() : undefined;
    for (const doc of docs) {
      const vector =
        fresh.get(doc.fingerprint) ??
        cache.get(doc.fingerprint) ??
        index?.hits.get(doc.fingerprint);
      if (vector?.length !== query.length) {
        // A provider may redeploy another encoder under the same model name.
        cache.clear();
        return null;
      }
      if (!doc.excerpt) links?.set(doc.key, vector);
      const score = cosine(query, vector);
      // Keep the whole transcript score. A stronger local match contributes
      // half the gap, so a few shared words cannot dominate by themselves.
      const prior = ranked.get(doc.key) ?? -Infinity;
      ranked.set(doc.key, Math.max(prior, doc.excerpt ? (prior + score) / 2 : score));
    }
    index?.stage(fresh);
    if (index) for (const [key, vector] of index.hits) cache.set(key, vector);
    for (const [key, vector] of fresh) cache.set(key, vector);
    while (cache.size > cacheLimit) cache.delete(cache.keys().next().value!);
    const result = [...ranked]
      .map(([key, score]) => ({ key, score }))
      .sort((a, b) => b.score - a.score);
    if (links && connect) {
      try {
        connect(result, (a, b) => {
          const x = links.get(a),
            y = links.get(b);
          return x && y ? cosine(x, y) : 0;
        });
      } finally {
        links.clear();
      }
    }
    return result;
  } catch {
    signal?.throwIfAborted();
    return null;
  }
}

/** A fallback for a missing reasoner, with tunable abstention gates. */
export function pickSemantic(ranked: RankedKey[] | null, config: SemanticConfig = {}) {
  const [best, second] = ranked ?? [];
  const threshold =
    typeof config.minScore === 'number' && Number.isFinite(config.minScore)
      ? config.minScore
      : 0.75;
  const margin =
    typeof config.minMargin === 'number' && Number.isFinite(config.minMargin)
      ? config.minMargin
      : 0.05;
  if (!best || best.score < threshold || (second && best.score - second.score < margin))
    return null;
  return { keys: [best.key], source: 'semantic' };
}

/** Interleave lexical/recency and semantic nominees while retaining tie rows. */
export function mergeCandidates<T extends { key: string }>(
  states: T[],
  ranked: RankedKey[] | null,
  limit = 32,
) {
  const rows = Map.groupBy(states, (row) => row.key);
  const semanticOrder = (ranked ?? []).flatMap((hit) => rows.get(hit.key) ?? []);
  const merged = new Set<T>();
  for (let i = 0; i < Math.max(states.length, semanticOrder.length) && merged.size < limit; i++) {
    if (states[i]) merged.add(states[i]);
    if (semanticOrder[i] && merged.size < limit) merged.add(semanticOrder[i]);
  }
  return [...merged];
}
