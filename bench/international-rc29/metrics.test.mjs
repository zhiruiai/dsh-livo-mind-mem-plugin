import assert from 'node:assert/strict';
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
