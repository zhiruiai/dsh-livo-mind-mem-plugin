import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dataset, fingerprint, hash, sha256, work } from './data.mjs';
import { evaluate, summarize } from './metrics.mjs';

const name = process.argv[2];
const cases = dataset(name);
const cluster = name === 'locomo';
const benchFile = (name) =>
  readFileSync(new URL('../' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const systems = {
  dsh: fingerprint(join(work, 'lib')),
  mem0: JSON.parse(benchFile('node_modules/mem0ai/package.json')).version,
};
assert.equal(systems.mem0, '3.3.1');
const exposure = () => ({ writes: 0, embeddings: 0, returned: [0, 0, 0] });
const counts = { dsh: exposure(), mem0: exposure() };
const primary = [];
const topOne = [];
const markedTurns = [];
const noFutureSessions = [];
let offered = 0;
for (const [history, c] of cases.entries()) {
  const turns = new Map(c.history.map((t) => [t.id, t]));
  assert.equal(turns.size, c.history.length);
  offered += turns.size;
  const outputs = {};
  for (const [arm, key] of Object.entries(systems)) {
    const parts = JSON.parse(readFileSync(join(work, name, arm, key, history + '.json')));
    assert.equal(parts.length, c.people);
    for (const [p, part] of parts.entries()) {
      assert.equal(part.rows.length, c.questions.length);
      const n = c.history.filter((t) => t.person === p).length;
      assert(Number.isInteger(part.writes) && part.writes >= 0 && part.writes <= n);
      if (arm === 'mem0') assert.equal(part.writes, n);
      counts[arm].writes += part.writes;
      counts[arm].embeddings += part.embeddings;
      for (const ids of part.rows) {
        assert(ids.length <= c.k && ids.every((id) => turns.get(id)?.person === p));
      }
    }
    outputs[arm] = c.questions.map((_, i) => parts.flatMap((part) => part.rows[i]));
  }
  function score(i, gold, key, budget) {
    const { type } = c.labels[i];
    const reachable = cluster
      ? new Set(gold.map((id) => turns.get(id).person)).size === gold.length
      : gold.length <= budget;
    const row = { history, type, reachable };
    for (const arm of Object.keys(systems)) {
      row[arm] = evaluate(outputs[arm][i].slice(0, budget), gold, key);
      assert(reachable || !row[arm].all);
    }
    return row;
  }
  for (const [i, { gold, userGold }] of c.labels.entries()) {
    for (const arm of Object.keys(systems)) counts[arm].returned[outputs[arm][i].length]++;
    const identity = (id) => id;
    const session = (id) => turns.get(id).session;
    const main = score(i, gold, cluster ? identity : session, 2);
    primary.push(main);
    if (!cluster) {
      if (!c.labels[i].futureTurns) noFutureSessions.push(main);
      topOne.push(score(i, gold, session, 1));
      if (userGold.length) {
        assert(userGold.every((id) => gold.includes(session(id))));
        markedTurns.push(score(i, userGold, identity, 2));
      }
    }
  }
}
assert(counts.dsh.embeddings > 0 && counts.mem0.embeddings >= offered);
if (!cluster) {
  assert.equal(markedTurns.length, 419);
  assert.equal(noFutureSessions.length, 401);
}
const source = cluster ? 'locomo10.json' : 'longmem.json';
const result = {
  dataset: cluster ? 'LoCoMo-10' : 'LongMemEval-S',
  sha256: {
    [source]: sha256[source],
    'bge.onnx': sha256['bge.onnx'],
    'tokenizer.json': sha256['tokenizer.json'],
    benchLockLf: hash(benchFile('package-lock.json')),
    mem0OssEsmLf: hash(benchFile('node_modules/mem0ai/dist/oss/index.mjs')),
    libJsLf: systems.dsh,
  },
  node: process.version,
  mem0ai: systems.mem0,
  histories: cases.length,
  offeredPerSystem: offered,
  counts,
  ...(cluster
    ? { evidenceAtOnePerSpeaker: summarize(primary, true) }
    : {
        sessionAtTwo: summarize(primary, false),
        sessionAtOne: summarize(topOne, false),
        markedUserTurnAtTwo: summarize(markedTurns, false),
        sessionAtTwoNoFutureTurns: summarize(noFutureSessions, false),
      }),
};
writeFileSync(join(work, name + '-metrics.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
