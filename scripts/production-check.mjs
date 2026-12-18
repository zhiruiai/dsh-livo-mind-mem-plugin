// Run after compilation with node scripts/production-check.mjs. No profile or credentials needed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { on } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { MemoryEngine } from 'dsh-mind-mem-plugin/engine';
import manifest from 'dsh-mind-mem-plugin/package.json' with { type: 'json' };

const cli = fileURLToPath(new URL('../' + manifest.bin['mindmem-storage'], import.meta.url));
const readers = 3;
const versions = ['blue', 'red', 'gold', 'green', 'amber', 'silver', 'white', null];
const key = 'scope/winter/shelf';
const scope = (subject, role) => ({ subject, role, speaker: subject, audience: [subject] });
const owner = scope('a', 'one');
const other = scope('b', 'one');
const otherRole = scope('a', 'two');
const query = { at: 100, text: 'What is my winter shelf?' };
const selection = { keys: [key] };
let stage = 'setup';

function write(db, principal, value, at) {
  return db.write({
    ...principal,
    id: 'v' + at,
    at,
    text: `My winter shelf is ${value}.`,
    facts: [{ key, value }],
    captureEpisodes: 'conversation',
  });
}

function read(db, principal = owner, overrides = {}) {
  const result = db.recall({ ...principal, ...query, ...overrides });
  if (result.value === null) {
    assert.equal(result.action, 'skip');
    assert.equal(result.evidence.length, 0);
  } else {
    assert.equal(result.key, key);
    assert.equal(result.evidence.length, 1);
    assert.equal(result.evidence[0].text, `My winter shelf is ${result.value}.`);
  }
  return result.value;
}

function checkScope(db, expected) {
  assert.equal(read(db), expected);
  assert.equal(read(db, other), 'black');
  assert.equal(read(db, otherRole), 'violet');
  assert.equal(read(db, owner, { selection, audience: ['a', 'b'] }), null);
  assert.equal(read(db, owner, { selection, text: 'What is my summer shelf?' }), null);
  if (expected === null) assert.equal(read(db, owner, { selection, asOf: 1 }), null);
  assert.equal(db.listObservations({ ...owner, ...query }).length, expected === null ? 0 : 1);
}

function reader({ file, committed }) {
  const db = new MemoryEngine(file);
  try {
    for (const [index, expected] of versions.entries()) {
      let racing = 0;
      // A read started before acknowledgement can see either side of that commit.
      while (Atomics.load(committed, 0) < index) {
        const value = read(db);
        assert.ok(value === versions[index - 1] || value === expected);
        racing++;
      }
      // The writer waits for every reader here before making the next change.
      checkScope(db, expected);
      parentPort.postMessage(racing);
    }
  } finally {
    db.close();
  }
}

async function exerciseReaders(db, file) {
  const committed = new Int32Array(new SharedArrayBuffer(4));
  const workers = [];
  let racingReads = 0;
  try {
    const signal = AbortSignal.timeout(30_000);
    const reports = Array.from({ length: readers }, () => {
      const worker = new Worker(new URL(import.meta.url), { workerData: { file, committed } });
      workers.push(worker);
      return on(worker, 'message', { signal, close: ['exit'] });
    });
    for (const [index, value] of versions.entries()) {
      if (index > 0) {
        stage = value === null ? 'concurrent-erasure' : 'concurrent-correction';
        if (value === null) {
          assert.equal(db.forget({ ...owner, id: 'erase', at: 50, key: 'shelf' }).deleted, index);
        } else {
          assert.equal(write(db, owner, value, index + 1).stored, 1);
        }
        Atomics.store(committed, 0, index);
      }
      const batch = await Promise.all(reports.map((stream) => stream.next()));
      for (const report of batch) {
        assert.ok(!report.done);
        racingReads += report.value[0];
      }
    }
    // Wait for the connections to close, including any worker errors during close.
    await Promise.all(reports.map(async (stream) => assert.ok((await stream.next()).done)));
    assert.ok(racingReads > 0);
    return racingReads;
  } finally {
    await Promise.allSettled(workers.map((worker) => worker.terminate()));
  }
}

function storage(action, ...args) {
  const result = spawnSync(process.execPath, [cli, action, ...args], {
    encoding: 'utf8',
    timeout: 15_000,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(result.stderr);
  return JSON.parse(result.stdout);
}

async function run(dir) {
  const file = join(dir, 'live.sqlite');
  const stale = join(dir, 'before.sqlite');
  const current = join(dir, 'after.sqlite');
  const checkpoint = join(dir, 'deletions.json');
  const restored = join(dir, 'restored.sqlite');
  stage = 'seed';
  const seed = new MemoryEngine(file);
  try {
    assert.equal(write(seed, owner, versions[0], 1).stored, 1);
    assert.equal(write(seed, other, 'black', 1).stored, 1);
    assert.equal(write(seed, otherRole, 'violet', 1).stored, 1);
  } finally {
    seed.close();
  }

  stage = 'reopen';
  const db = new MemoryEngine(file);
  let racingReads;
  try {
    checkScope(db, versions[0]);
    stage = 'online-backup';
    const before = storage('backup', file, stale);
    stage = 'readers';
    racingReads = await exerciseReaders(db, file);
    checkScope(db, null);
    stage = 'checkpoint';
    const stamp = storage('checkpoint', file, checkpoint);
    const live = storage('check', file);
    assert.deepEqual(live, { ...stamp, integrity: 'ok' });
    assert.equal(before.storeId, stamp.storeId);
    assert.notEqual(before.erasuresSha256, stamp.erasuresSha256);
    stage = 'reject-stale-snapshot';
    assert.throws(
      () => storage('restore', stale, checkpoint, before.sha256, restored),
      /checkpoint disagree/,
    );
    assert.ok(!existsSync(restored));
    stage = 'restore';
    const after = storage('backup', file, current);
    assert.equal(storage('restore', current, checkpoint, after.sha256, restored).restored, true);
    assert.deepEqual(storage('check', restored), live);
  } finally {
    db.close();
  }

  stage = 'restored-replay';
  const copy = new MemoryEngine(restored);
  try {
    checkScope(copy, null);
    assert.equal(write(copy, owner, versions[0], 1).duplicate, true);
    assert.equal(write(copy, owner, 'orange', 49).stored, 0);
    checkScope(copy, null);
  } finally {
    copy.close();
  }
  return {
    readers,
    committedRounds: versions.length,
    racingReads,
    staleSnapshotRejected: true,
    liveIntegrity: 'ok',
    restoredIntegrity: 'ok',
    delayedWriteBlocked: true,
  };
}

if (!isMainThread) {
  reader(workerData);
} else {
  const start = performance.now();
  const info = {
    version: manifest.version,
    node: process.version,
    sqlite: process.versions.sqlite,
  };
  try {
    const root = resolve(tmpdir());
    const dir = mkdtempSync(join(root, 'mindmem-production-'));
    let report;
    try {
      report = await run(dir);
      stage = 'cleanup';
    } finally {
      assert.equal(dirname(dir), root);
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
    console.log(
      JSON.stringify({
        ...info,
        ok: true,
        ...report,
        elapsedMs: Math.round(performance.now() - start),
      }),
    );
  } catch {
    // Neither assertion diffs nor CLI stderr should expose source text or paths.
    console.error(JSON.stringify({ ...info, ok: false, stage }));
    process.exitCode = 1;
  }
}
