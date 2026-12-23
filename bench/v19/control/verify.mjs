import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const read = (p) => readFileSync(p, 'utf8').replaceAll('\r\n', '\n'),
  sha = (s) => createHash('sha256').update(s).digest('hex'),
  hash = (x) => sha(JSON.stringify(x, null, 2) + '\n');
const a = JSON.parse(read(join(import.meta.dirname, 'writes.json')));
assert.equal(hash(a), '03ed6b99503dec97e3b457902ad214229a3e2cd4363a80654ac5645a52e7eb86');
assert.equal(hash(a.protocol), 'f7a33e961de53761d6ce5a2379017f957974b026ae6bfe26b59b8134d96a81fe');
assert.equal(
  a.protocol.archive,
  'bf97ba9d8079a03eccba398d4076e3a45f52d9a1de1910da834d239448061e3b',
);
function summary(w, c, v) {
  assert.equal(w.length, 88);
  const ids = new Set(w.map((r) => r.id));
  assert.equal(ids.size, w.length);
  assert(c.every((x) => ids.has(x.id)) && v.every((x) => ids.has(x.id)));
  const sum = (xs, k) => xs.reduce((s, x) => s + (x[k] ?? 0), 0);
  const part = (xs) => ({
    calls: xs.length,
    input: sum(xs, 'input'),
    cached: sum(xs, 'cached'),
    output: sum(xs, 'output'),
    errors: xs.filter((x) => x.error).length,
    truncated: xs.filter((x) => x.finish === 'length').length,
    missing: xs.filter((x) => x.input == null || x.output == null).length,
    totalMs: sum(xs, 'ms'),
  });
  return {
    writes: w.length,
    completed: w.filter((x) => x.status === 'completed').length,
    writeTurnMs: sum(w, 'ms'),
    all: part(c),
    primary: part(c.filter((x) => x.cap === 768)),
    other: part(c.filter((x) => x.cap !== 768)),
    vectors: {
      calls: v.length,
      texts: sum(v, 'n'),
      tokens: sum(v, 'tokens'),
      errors: v.filter((x) => x.status !== 200).length,
      totalMs: sum(v, 'ms'),
    },
  };
}
// Both write-only controls use the tested history, in exactly the same order.
export function compareWrites(a, b) {
  assert.equal(hash(b.protocol), a.protocol.protocol);
  assert.equal(hash(b.history), a.protocol.history);
  assert.deepEqual(
    a.writes.map((r) => r.id),
    b.history.map((x) => x.id),
  );
  assert.deepEqual(
    a.writes.map((r) => r.id),
    b.candidateWrites.map((x) => x.id),
  );
  const host = b.calls.filter((x) => x.group === 'candidate' && x.phase === 'write'),
    vectors = b.vectorCalls
      .filter((x) => x.group === 'candidate' && x.phase === 'write')
      .map((x) => ({ ...x, ms: x.elapsedMs }));
  const prior = summary(a.writes, a.calls, a.vectorCalls);
  const current = summary(b.candidateWrites, host, vectors);
  return { prior, current };
}
export function verifyCost(b, pinned) {
  assert.equal(hash(a.protocol), pinned.costProtocol);
  assert.equal(hash(a), pinned.costControl);
  const { prior, current } = compareWrites(a, b);
  const metrics = (s) => [
    s.completed,
    s.all.calls,
    s.other.calls,
    s.all.input,
    s.all.output,
    s.vectors.calls,
    s.vectors.texts,
    s.vectors.tokens,
    s.all.errors,
    s.all.truncated,
    s.all.missing,
    s.vectors.errors,
  ];
  assert.deepEqual(metrics(prior), [88, 180, 92, 75456, 7217, 170, 2227, 68470, 0, 0, 0, 0]);
  assert.deepEqual(metrics(current), [88, 129, 41, 43809, 5141, 83, 939, 28791, 0, 0, 0, 0]);
  console.log('88 DSH writes, auxiliary calls', prior.other.calls, '->', current.other.calls);
}
