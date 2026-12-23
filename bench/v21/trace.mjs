// Post-hoc diagnostic only. Runs after every prompt was rendered to avoid
// warming the tested cache. Never sends results to the answer model.
import assert from 'node:assert/strict';

export async function trace({ load, visible, history, queries, semantic, failures }) {
  const { selectSources } = await load('retrieval/evidence-pair');
  const { rankStates } = await load('retrieval/semantic');
  const values = visible.map((r) => r.value);
  const byKey = new Map(visible.map((r) => [r.key, r.value]));
  assert.equal(byKey.size, visible.length);
  let available = 0,
    shortlist = 0,
    top4 = 0,
    quantity = 0;
  const gained = [],
    lost = [];
  for (const { id, query, gold, category } of queries) {
    const pool = selectSources(query, values, true, 'rank') ?? [];
    const ranked = await rankStates({
      states: visible,
      text: query,
      config: { ...semantic, timeoutMs: 30000 },
    });
    assert.equal(ranked?.length, visible.length, 'incomplete scoped ranking');
    const top = ranked.slice(0, 4).map((r) => byKey.get(r.key));
    const both = (rows) => gold.relevantPositions.every((p) => rows.includes(history[p - 1].text));
    if (both(values)) available++;
    if (both(pool.map((i) => values[i]))) shortlist++;
    if (both(top)) {
      top4++;
      if (category === 'quantity') quantity++;
      if (failures.includes(id)) gained.push(id);
    } else if (!failures.includes(id)) lost.push(id);
  }
  console.log({ available, shortlist, top4, quantity, gained, lost });
}
