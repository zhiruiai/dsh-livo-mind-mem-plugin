import assert from 'node:assert/strict';

const arms = ['dsh', 'mem0'];
const sum = (rows, f) => rows.reduce((s, r) => s + f(r), 0);
const rounded = (value) => Number(value.toFixed(6));

// Budget applies to the returned turns, before any session deduplication.
export function evaluate(ids, labels, key) {
  const gold = new Set(labels);
  assert(gold.size);
  const retrieved = new Set(ids.map(key));
  const hits = gold.intersection(retrieved).size;
  return { any: Number(hits > 0), all: Number(hits === gold.size), recall: hits / gold.size };
}

// Resample whole dialogues for LoCoMo. LongMemEval-S has one question per
// history, so resample questions within each question type, preserving counts.
function interval(rows, metric, cluster) {
  let seed = 7231;
  const delta = (r) => r.dsh[metric] - r.mem0[metric];
  const groups = Object.values(Object.groupBy(rows, (r) => (cluster ? r.history : r.type)));
  const strata = cluster
    ? [groups.map((g) => [sum(g, delta), g.length])]
    : groups.map((g) => g.map((r) => [delta(r), 1]));
  const values = [];
  for (let i = 0; i < 10000; i++) {
    let d = 0,
      n = 0;
    for (const group of strata) {
      for (let j = 0; j < group.length; j++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const [v, size] = group[Math.floor((seed / 2 ** 32) * group.length)];
        d += v;
        n += size;
      }
    }
    values.push(d / n);
  }
  values.sort((a, b) => a - b);
  return [rounded(values[249]), rounded(values[9749])];
}
function contrast(rows, key, cluster) {
  return {
    dshOnly: sum(rows, (r) => Number(r.dsh[key] > r.mem0[key])),
    mem0Only: sum(rows, (r) => Number(r.mem0[key] > r.dsh[key])),
    both: sum(rows, (r) => r.dsh[key] * r.mem0[key]),
    neither: sum(rows, (r) => (1 - r.dsh[key]) * (1 - r.mem0[key])),
    delta: rounded(sum(rows, (r) => r.dsh[key] - r.mem0[key]) / rows.length),
    paired95: interval(rows, key, cluster),
  };
}
function totals(rows) {
  const result = { n: rows.length, reachableAll: sum(rows, (r) => Number(r.reachable)) };
  for (const arm of arms) {
    result[arm] = {
      any: sum(rows, (r) => r[arm].any),
      all: sum(rows, (r) => r[arm].all),
      meanRecall: rounded(sum(rows, (r) => r[arm].recall) / rows.length),
    };
  }
  return result;
}
export function summarize(rows, cluster) {
  assert(rows.length);
  return {
    ...totals(rows),
    pairedAny: contrast(rows, 'any', cluster),
    pairedAll: contrast(rows, 'all', cluster),
    byType: Object.fromEntries(
      Object.entries(Object.groupBy(rows, (r) => r.type)).map(([k, g]) => [k, totals(g)]),
    ),
  };
}
