import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { evaluate, summarize } from './metrics.mjs';

test('duplicate sessions consume turn budget but receive credit only once', () => {
  const session = (id) => ({ a: 2, b: 2, c: 3 })[id];
  assert.deepEqual(evaluate(['a', 'b'], [2, 3], session), { any: 1, all: 0, recall: 0.5 });
  assert.deepEqual(evaluate(['a', 'c'], [2, 3], session), { any: 1, all: 1, recall: 1 });
});

test('a missing citation is a miss and empty gold sets cannot score', () => {
  assert.deepEqual(
    evaluate([], ['a'], (x) => x),
    { any: 0, all: 0, recall: 0 },
  );
  assert.throws(() => evaluate([], [], (x) => x));
});

test('paired summaries count every question and keep the resampling unit', () => {
  const hit = { any: 1, all: 1, recall: 1 },
    miss = { any: 0, all: 0, recall: 0 };
  const rows = [
    { history: 0, type: 'a', reachable: true, dsh: hit, mem0: miss },
    { history: 0, type: 'a', reachable: true, dsh: hit, mem0: miss },
    { history: 1, type: 'b', reachable: true, dsh: miss, mem0: hit },
  ];
  const clustered = summarize(rows, true);
  assert.equal(clustered.n, 3);
  assert.equal(clustered.pairedAny.delta, 0.333333);
  assert.deepEqual(clustered.pairedAny.paired95, [-1, 1]);
  assert.deepEqual(summarize(rows, false).pairedAll.paired95, [0.333333, 0.333333]);
});

const count = (n) => Number.isSafeInteger(n) && n >= 0;

function checkPublishedSummary(summary, prior) {
  const groups = Object.values(summary.byType);
  const sum = (f) => groups.reduce((n, group) => n + f(group), 0);
  assert.deepEqual(Object.keys(summary.byType).sort(), Object.keys(prior.byType).sort());
  for (const [type, group] of Object.entries(summary.byType)) {
    for (const key of ['n', 'reachableAll', 'mem0'])
      assert.deepEqual(group[key], prior.byType[type][key], type);
    for (const { any, all, meanRecall } of [group.dsh, group.mem0]) {
      assert.ok(count(any) && count(all) && Number.isFinite(meanRecall));
      assert.ok(all <= group.reachableAll && all <= any && any <= group.n);
      assert.ok(all / group.n - 1e-6 <= meanRecall && meanRecall <= any / group.n + 1e-6);
    }
  }
  for (const key of ['n', 'reachableAll']) {
    const total = sum((g) => g[key]);
    assert.equal(summary[key], total, key);
  }
  for (const arm of ['dsh', 'mem0']) {
    // Both the group means and the overall mean were rounded to six decimals.
    const mean = sum((g) => g.n * g[arm].meanRecall) / summary.n;
    assert.ok(Math.abs(summary[arm].meanRecall - mean) <= 1e-6);
    for (const metric of ['any', 'all']) {
      const hits = sum((g) => g[arm][metric]);
      assert.equal(summary[arm][metric], hits, metric);
    }
  }
  for (const [metric, pair] of [
    ['any', summary.pairedAny],
    ['all', summary.pairedAll],
  ]) {
    const { dshOnly, mem0Only, both, neither, delta, paired95 } = pair;
    assert.ok([dshOnly, mem0Only, both, neither].every(count));
    assert.equal(dshOnly + mem0Only + both + neither, summary.n);
    assert.equal(dshOnly + both, summary.dsh[metric]);
    assert.equal(mem0Only + both, summary.mem0[metric]);
    assert.equal(delta, Number(((dshOnly - mem0Only) / summary.n).toFixed(6)));
    assert.ok(paired95.length === 2 && paired95.every(Number.isFinite));
    assert.ok(-1 <= paired95[0] && paired95[0] <= paired95[1] && paired95[1] <= 1);
  }
}

test('published RC33 totals, type breakdowns and pair counts agree under the RC29 protocol', () => {
  const report = (rc, name) =>
    JSON.parse(
      readFileSync(new URL(`../international-rc${rc}/${name}-metrics.json`, import.meta.url)),
    );
  const build = report(33, 'longmem').sha256.libJsLf;
  assert.match(build, /^[a-f0-9]{64}$/u);
  for (const name of ['longmem', 'locomo']) {
    const current = report(33, name);
    const prior = report(29, name);
    assert.deepEqual(current.sha256, { ...prior.sha256, libJsLf: build });
    for (const key of ['dataset', 'mem0ai', 'histories', 'offeredPerSystem'])
      assert.equal(current[key], prior[key]);
    assert.deepEqual(current.counts.mem0, prior.counts.mem0);
    const main = current.sessionAtTwo ?? current.evidenceAtOnePerSpeaker;
    for (const { writes, embeddings, returned } of [current.counts.dsh, current.counts.mem0]) {
      assert.ok(count(writes) && writes <= current.offeredPerSystem && count(embeddings));
      assert.ok(returned.length === 3 && returned.every(count));
      assert.equal(returned[0] + returned[1] + returned[2], main.n);
    }
    for (const [key, summary] of Object.entries(prior))
      if (summary.byType) checkPublishedSummary(current[key], summary);
  }
});
