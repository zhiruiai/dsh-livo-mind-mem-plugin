import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { apply } from '../lib/harness/plugin.js';
import { MemoryEngine } from '../lib/memory/engine.js';
import { openProtected } from '../lib/memory/protected.js';
import { hasVectorIndex, requireSchema } from '../lib/memory/schema.js';
import { storageCommand } from '../lib/memory/storage.js';
import { rankStates } from '../lib/retrieval/semantic.js';
import { testEncryptedStore } from './device.mjs';

const scope = { role: 'assistant', subject: 'u', speaker: 'u', audience: ['u'] };
const question = '先前提到了哪座展馆？';
const config = { url: 'http://fixture.invalid', model: 'tiny', persistObservations: true };
const query = { ...scope, at: 100, text: question };
const save = (e, id, at, text = '小潘：我去了水墨馆。\n阿林：那里有新展览。', role = scope.role) =>
  e.importDialogue({ ...scope, role, id, at, text });
const rank = (e, options = config, read = query) =>
  rankStates({ states: e.listObservations(read, 'passage'), text: question, config: options });

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'mind-vectors-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  const calls = [];
  const provider = { vector: [3, 4] };
  t.mock.method(globalThis, 'fetch', async (_, { body }) => {
    const { input } = JSON.parse(body);
    calls.push(input);
    return Response.json({
      data: input.map((_, index) => ({ index, embedding: provider.vector })),
    });
  });
  return { path: join(dir, 'memory.db'), calls, provider };
}

function inspect(
  path,
  fn = (db) =>
    db
      .prepare('SELECT id FROM mem_observation_vectors ORDER BY id')
      .all()
      .map((r) => r.id),
) {
  const db = new DatabaseSync(path);
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

test('opt-in indexes only authorized documents, never the query or a selected transcript excerpt', async (t) => {
  const { path, calls } = await fixture(t);
  let e = new MemoryEngine(path);
  save(e, 'a', 10);
  await rank(e, { ...config, persistObservations: undefined });
  e.close();
  assert.equal(inspect(path, hasVectorIndex), false);
  const excerpt = '我去了水墨馆';
  for (let n = 0; n < 2; n++) {
    e = new MemoryEngine(path);
    const states = e.listObservations(query, 'passage');
    const dialogueQuotes = new Map([[states[0].key, excerpt]]);
    const before = e.revision();
    const result = await rankStates({ states, dialogueQuotes, text: question, config });
    assert.ok(result[0].score > 0.99);
    assert.equal(e.revision(), before);
    assert.equal(await rankStates({ states: [{ ...states[0] }], text: question, config }), null);
    assert.deepEqual(await rank(e, config, { ...query, audience: ['u', 'other'] }), []);
    e.close();
  }
  assert.deepEqual(
    calls.map((row) => row.length),
    [2, 1, 2, 1, 1],
  );
  assert.deepEqual(calls[1], [question]);
  assert.deepEqual(calls[3], [question]);
  assert.deepEqual(calls[4], [excerpt]);
  assert.deepEqual(inspect(path), ['a']);
  const copy = path + '.backup';
  await storageCommand(['backup', path, copy]);
  assert.equal(inspect(copy, hasVectorIndex), false);
  assert.deepEqual(inspect(path), ['a']);
});

test('new sources alone incur embedding cost, with isolation by identity, encoder and dimensions', async (t) => {
  const { path, calls, provider } = await fixture(t);
  let e = new MemoryEngine(path);
  save(e, 'a', 10);
  save(e, 'a', 10, undefined, 'other');
  await rank(e);
  e.close();
  e = new MemoryEngine(path);
  save(e, 'b', 20, '小陈：我去了雕塑馆。\n阿林：那里有旧展览。');
  assert.equal((await rank(e)).length, 2);
  await rank(e, config, { ...query, role: 'other' });
  e.close();
  assert.deepEqual(
    calls.map((row) => row.length),
    [1, 1, 1, 1, 1, 1],
  );
  assert.match(calls[3][0], /雕塑馆/u);
  e = new MemoryEngine(path);
  provider.vector = [1, 0, 0];
  assert.equal((await rank(e)).length, 2);
  e.close();
  e = new MemoryEngine(path);
  await rank(e);
  await rank(e, { ...config, model: 'other' });
  e.close();
  assert.deepEqual(
    calls.slice(6).map((row) => row.length),
    [1, 2, 1, 1, 2],
  );
});

test('batch-sensitive encoders see the same standalone query before and after a restart', async (t) => {
  const { path } = await fixture(t);
  globalThis.fetch.mock.mockImplementation(async (_, { body }) => {
    const { input } = JSON.parse(body);
    return Response.json({
      data: input.map((text, index) => ({
        index,
        embedding: text === question ? [1, input.length > 1 ? 0.1 : 0] : [1, 1.8],
      })),
    });
  });
  const scores = [];
  for (let n = 0; n < 2; n++) {
    const e = new MemoryEngine(path);
    try {
      if (!n) save(e, 'a', 10);
      scores.push((await rank(e))[0].score);
    } finally {
      e.close();
    }
  }
  assert.equal(scores[0], scores[1]);
  assert(scores[0] < 0.5);
});

test('a multibatch archive reopens with one query and only newly admitted sources', async (t) => {
  const { path, calls } = await fixture(t);
  const read = { ...query, at: 200 };
  let e = new MemoryEngine(path);
  for (let i = 1; i <= 130; i++)
    save(e, String(i), i, '小潘：我去了第' + i + '号展馆。\n阿林：那里有新展览。');
  const first = await rank(e, config, read);
  assert.equal(first.length, 130);
  e.close();
  e = new MemoryEngine(path);
  assert.deepEqual(await rank(e, config, read), first);
  save(e, 'next', 131);
  assert.equal((await rank(e, config, read)).length, 131);
  e.close();
  assert.deepEqual(
    calls.map((row) => row.length),
    [1, 64, 64, 2, 1, 1, 1],
  );
});

test('pruning and erasures remove committed vectors and prevent pending entries returning', async (t) => {
  const { path } = await fixture(t);
  let e = new MemoryEngine(path, { observationLimit: 1 });
  save(e, 'a', 10);
  await rank(e);
  e.close();
  e = new MemoryEngine(path, { observationLimit: 1 });
  save(e, 'b', 20, '小陈：我去了雕塑馆。\n阿林：那里有旧展览。');
  assert.deepEqual(inspect(path), []);
  await rank(e);
  save(e, 'c', 30);
  await rank(e);
  e.close();
  assert.deepEqual(inspect(path), ['c']);
  e = new MemoryEngine(path);
  await rank(e, { ...config, model: 'changed' });
  const peer = new MemoryEngine(path);
  peer.forget({ ...scope, id: 'erase', at: 40 });
  peer.close();
  e.close();
  assert.deepEqual(inspect(path), []);
});

test('invalid vectors are re-embedded, failing inserts roll back and foreign tables are refused', async (t) => {
  const { path, calls } = await fixture(t);
  let e = new MemoryEngine(path);
  save(e, 'a', 10);
  await rank(e);
  e.close();
  inspect(path, (db) =>
    db.exec(`UPDATE mem_observation_vectors SET vector=zeroblob(8);
    CREATE TRIGGER reject_insert BEFORE INSERT ON mem_observation_vectors
    BEGIN SELECT RAISE(ABORT, 'fixture'); END`),
  );
  e = new MemoryEngine(path);
  assert.equal((await rank(e)).length, 1);
  e.close();
  assert.deepEqual(
    calls.map((row) => row.length),
    [1, 1, 1, 1],
  );
  assert.equal(
    inspect(
      path,
      (db) => db.prepare('SELECT hex(vector) AS v FROM mem_observation_vectors').get().v,
    ),
    '0000000000000000',
  );
  inspect(path, (db) => {
    db.exec('DROP TABLE mem_observation_vectors; CREATE TABLE mem_observation_vectors(other TEXT)');
    assert.throws(() => requireSchema(db, true), /Incompatible/u);
  });
  e = new MemoryEngine(path);
  assert.throws(() => e.clearObservationVectors(), /Incompatible/u);
  e.close();
});

for (const mode of ['local', 'pq']) {
  testEncryptedStore(
    mode + ' persists inside SQLCipher, supports migration and explicit DSH opt-out',
    async (t) => {
      const { path, calls } = await fixture(t);
      const keys = mode === 'pq' ? [path + '.recovery'] : [];
      if (keys.length) await storageCommand(['keygen', ...keys]);
      await storageCommand(['init', path, mode, ...keys]);
      const encryption = { mode };
      for (let n = 0; n < 2; n++) {
        const e = await MemoryEngine.open(path, { encryption });
        if (!n) save(e, 'a', 10);
        await rank(e);
        e.close();
      }
      assert.deepEqual(
        calls.map((row) => row.length),
        [1, 1, 1],
      );
      const migrated = path + '.migrated';
      await storageCommand(['migrate', path, migrated, 'local']);
      const copy = await openProtected(migrated, 'local');
      assert.equal(hasVectorIndex(copy.db), false);
      copy.db.close();
      let dispose;
      await apply(
        {
          get() {},
          effect: (setup) => {
            dispose = setup();
          },
          inject() {},
        },
        { commandsOnly: true, dbPath: path, encryption, semantic: { persistObservations: false } },
      );
      dispose();
      const { db } = await openProtected(path, mode);
      assert.equal(hasVectorIndex(db), false);
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM mem_observations').get().n, 1);
      db.close();
    },
  );
}
