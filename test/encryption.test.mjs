import assert from 'node:assert/strict';
import { channel } from 'node:diagnostics_channel';
import { mkdtemp, readFile, rm, writeFile, stat, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { apply } from '../lib/harness/plugin.js';
import { apply as route } from '../lib/harness/headless-router.js';
import { storageCommand as run } from '../lib/memory/storage.js';
import { openProtected } from '../lib/memory/protected.js';
import { testEncryptedStore } from './device.mjs';

const scope = { role: 'assistant', subject: 'a', speaker: 'a', audience: ['a'] };
const marker = '独立合成样本-白釉花瓶-7531';
const step = '独立流程样本-检查封签-2375';
const flow = (db, text, at = 11) =>
  db.workflow({ ...scope, command: true, text: 'flow ' + text, at, id: 'flow-' + at });
const setFlow = (db) => assert.equal(flow(db, 'set 入库 = ' + step + ' > 登记').kind, 'success');
const checkFlow = (db) => assert.ok(flow(db, 'show 入库').text.includes(step));
const save = (engine, at = 10) =>
  engine.write({
    ...scope,
    id: 'f' + at,
    at,
    text: '我的收藏是' + marker + '。',
    facts: [{ key: '收藏', value: marker }],
    captureEpisodes: 'conversation',
  });
const read = (db) =>
  db.recall({ ...scope, at: 100, text: 'get 收藏', selection: { keys: ['收藏'] } }).value;
const open = (path, mode) => MemoryEngine.open(path, { encryption: { mode } });
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'mind-encrypted-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  return (name) => join(dir, name);
}

test('bad policy and missing encrypted database cannot silently create a plain file', async (t) => {
  const file = (await fixture(t))('missing');
  for (const mode of ['pq', 'local', 'unknown', null, undefined]) {
    assert.throws(() => new MemoryEngine(file, { encryption: { mode } }));
    await assert.rejects(open(file, mode));
  }
  await assert.rejects(stat(file), { code: 'ENOENT' });
});

test('commandsOnly never registers model or session listeners', async (t) => {
  const dbPath = (await fixture(t))('commands');
  let command, dispose;
  await apply(
    {
      get: () => undefined,
      effect: (setup) => {
        dispose = setup();
      },
      inject: (_, register) =>
        register({
          commands: {
            register: (def) => {
              command = def;
            },
          },
        }),
      on: () => assert.fail('unexpected model or session hook'),
    },
    { dbPath, commandsOnly: true },
  );
  try {
    assert.equal(command.name, 'mindmem');
  } finally {
    dispose();
  }
});

test('encrypted startup leaves a missing parent untouched, plain startup creates it', async (t) => {
  const dir = (await fixture(t))('absent');
  const dbPath = join(dir, 'memory.sqlite');
  let dispose;
  const ctx = {
    get: () => undefined,
    inject() {},
    effect: (setup) => { dispose = setup(); },
  };
  await assert.rejects(apply(ctx, { dbPath, encryption: { mode: 'pq' } }));
  await assert.rejects(stat(dir), { code: 'ENOENT' });
  await apply(ctx, { dbPath, commandsOnly: true });
  try {
    assert((await stat(dbPath)).isFile());
  } finally {
    dispose();
  }
});

test('headless waits for this host to finish unlocking before dispatching a command', async (t) => {
  const gate = Promise.withResolvers();
  const exit = Promise.withResolvers();
  t.mock.method(MemoryEngine, 'open', () => gate.promise);
  let ready = false,
    dispatched = false;
  const services = {
    agents: { create: async () => ({ agent: {} }) },
    sessions: { flush: async () => {} },
    commands: {
      register() {
        ready = true;
      },
      execute() {
        dispatched = true;
        return ready ? { result: { kind: 'success' } } : undefined;
      },
    },
    appExit: exit.resolve,
  };
  const root = {};
  const get = (name) => services[name];
  const startup = apply(
    { root, get, effect() {}, inject: (_, callback) => callback(services) },
    { dbPath: ':memory:', commandsOnly: true, encryption: { mode: 'pq' } },
  );
  route({ root, get }, { task: '/mindmem get test' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(dispatched, false);
  gate.resolve({});
  await startup;
  assert.equal(await exit.promise, 0);
  assert.ok(ready && dispatched);
});

test('diagnostics report startup duration without a path or key on failure', async (t) => {
  const dbPath = (await fixture(t))('private');
  const operations = channel('dsh-mind-mem.operation');
  const events = [];
  const listen = (event) => events.push(event);
  operations.subscribe(listen);
  try {
    await assert.rejects(apply({ get: () => undefined }, { dbPath, encryption: { mode: 'pq' } }));
    assert.equal(events.length, 1);
    const { durationMs, ...event } = events[0];
    assert(Number.isFinite(durationMs) && durationMs >= 0);
    assert.deepEqual(event, { operation: 'open', outcome: 'error' });
  } finally {
    operations.unsubscribe(listen);
  }
});

testEncryptedStore(
  'protected startup rejects missing erasures instead of recreating an empty deletion history',
  async (t) => {
    const live = (await fixture(t))('broken');
    await run(['init', live, 'local']);
    const { db } = await openProtected(live, 'local');
    try {
      db.exec('DROP TABLE mem_erasures');
    } finally {
      db.close();
    }
    const bytes = await readFile(live);
    await assert.rejects(open(live, 'local'));
    await assert.rejects(run(['check', live]));
    assert.deepEqual(await readFile(live), bytes);
  },
);

testEncryptedStore(
  'two live connections observe corrections and erasures without caching private values',
  async (t) => {
    const f = await fixture(t),
      file = f('two');
    await run(['keygen', f('recovery.key')]);
    await run(['init', file, 'pq', f('recovery.key')]);
    await rm(f('recovery.key'));
    const a = await open(file, 'pq'),
      b = await open(file, 'pq');
    try {
      save(a);
      assert.equal(read(b), marker);
      const visible = { ...scope, at: 100, text: '我的收藏是什么？' };
      b.recall(visible);
      const epoch = b.embeddingEpoch();
      a.write({
        ...scope,
        at: 11,
        id: 'correction',
        text: '收藏改为铜壶',
        facts: [{ key: '收藏', value: '铜壶' }],
      });
      assert.notEqual(b.embeddingEpoch(), epoch);
      assert.equal(read(b), '铜壶');
      assert.equal(
        b.recall({
          ...visible,
          subject: 'other',
          speaker: 'other',
          audience: ['other'],
          selection: { keys: ['收藏'] },
        }).value,
        null,
      );
      a.forget({ ...scope, id: 'erase', key: '收藏', at: 12 });
      assert.equal(read(b), null);
      assert.equal(save(b, 8).stored, 0);
    } finally {
      a.close();
      b.close();
    }
  },
);

async function journal(path, mode, change = '') {
  const { db } = await openProtected(path, mode);
  try {
    assert.equal(db.prepare('PRAGMA synchronous').get().synchronous, 2);
    return db.prepare('PRAGMA journal_mode' + change).get().journal_mode;
  } finally {
    db.close();
  }
}

testEncryptedStore(
  'opening an old store preserves DELETE until migration to a new WAL store',
  async (t) => {
    const f = await fixture(t);
    await run(['init', f('old'), 'local']);
    assert.equal(await journal(f('old'), 'local', '=DELETE'), 'delete');
    const engine = await open(f('old'), 'local');
    try {
      save(engine);
    } finally {
      engine.close();
    }
    await run(['migrate', f('old'), f('new'), 'local']);
    assert.equal(await journal(f('old'), 'local'), 'delete');
    assert.equal(await journal(f('new'), 'local'), 'wal');
    const copy = await open(f('new'), 'local');
    try {
      assert.equal(read(copy), marker);
    } finally {
      copy.close();
    }
  },
);

for (const mode of ['local', 'pq'])
  testEncryptedStore(
    mode + ' WAL backup, encrypted checkpoint, independent restore and erasure',
    async (t) => {
      const f = await fixture(t);
      const live = f('live'),
        snap = f('snapshot'),
        stamp = f('checkpoint'),
        restored = f('new');
      const keys = mode === 'pq' ? [f('offline.key')] : [];
      if (keys.length) await run(['keygen', ...keys]);
      const { storeId } = await run(['init', live, mode, ...keys]);
      assert.equal((await run(['check', live])).mode, mode);
      assert.throws(() => new MemoryEngine(live));
      await assert.rejects(open(live, mode === 'local' ? 'pq' : 'local'));
      assert.equal(await journal(live, mode), 'wal');
      const db = await open(live, mode);
      try {
        assert.equal(save(db).stored, 1);
        assert.equal(save(db).duplicate, true);
        assert.equal(read(db), marker);
        setFlow(db);
        const { sha256 } = await run(['backup', live, snap]);
        const latest = await run(['checkpoint', live, stamp]);
        assert.equal(latest.storeId, storeId);
        for (const name of [live, live + '-wal', live + '.sealed', snap, stamp]) {
          const data = await readFile(name);
          assert(!data.includes(marker));
          assert(!data.includes(step));
          assert(!data.includes('SQLite format 3'));
          assert(!data.includes(storeId));
        }
        const plain = new DatabaseSync(live, { readOnly: true });
        try {
          assert.throws(() => plain.prepare('SELECT * FROM mem_states').all());
        } finally {
          plain.close();
        }
        const args = ['restore', snap, stamp, sha256, restored];
        await assert.rejects(
          run(['restore', snap, stamp, '0'.repeat(64), restored, ...keys]),
          /SHA-256/,
        );
        if (keys.length) {
          await assert.rejects(run(args));
          await run(['keygen', f('wrong.key')]);
          await assert.rejects(run([...args, f('wrong.key')]));
        }
        assert.equal((await run([...args, ...keys])).storeId, storeId);
        assert.equal(await journal(restored, mode), 'wal');
        await assert.rejects(stat(snap + '-wal'), { code: 'ENOENT' });
        const copy = await open(restored, mode);
        try {
          assert.equal(read(copy), marker);
          checkFlow(copy);
        } finally {
          copy.close();
        }
        assert.notDeepEqual(await readFile(live + '.sealed'), await readFile(restored + '.sealed'));
        assert.equal(flow(db, 'forget 入库', 19).kind, 'success');
        await run(['checkpoint', live, f('after-flow')]);
        await assert.rejects(
          run(['restore', snap, f('after-flow'), sha256, f('old-flow'), ...keys]),
          /checkpoint disagree/,
        );
        db.forget({ ...scope, id: 'delete', at: 20, key: '收藏' });
        await run(['checkpoint', live, f('latest')]);
        await assert.rejects(
          run(['restore', snap, f('latest'), sha256, f('stale'), ...keys]),
          /checkpoint disagree/,
        );
        await assert.rejects(stat(f('stale')), { code: 'ENOENT' });
      } finally {
        db.close();
      }
    },
  );

testEncryptedStore(
  'explicit migration off → pq → local → plain keeps identity and never overwrites a destination',
  async (t) => {
    const f = await fixture(t);
    const db = new MemoryEngine(f('plain'));
    try {
      save(db);
      setFlow(db);
    } finally {
      db.close();
    }
    const original = await run(['check', f('plain')]);
    await run(['keygen', f('key')]);
    await assert.rejects(run(['keygen', f('key')]), { code: 'EEXIST' });
    await run(['migrate', f('plain'), f('pq'), 'pq', f('key')]);
    await run(['migrate', f('pq'), f('local'), 'local']);
    await assert.rejects(run(['decrypt', f('local'), f('plain')]), /new destination/);
    await run(['decrypt', f('local'), f('off')]);
    for (const mode of ['pq', 'local', 'off']) {
      assert.equal((await run(['check', f(mode)])).storeId, original.storeId);
      const engine = await open(f(mode), mode);
      try {
        assert.equal(read(engine), marker);
        checkFlow(engine);
      } finally {
        engine.close();
      }
    }
    const before = await readFile(f('pq'));
    await writeFile(f('pq.sealed'), await readFile(f('local.sealed')));
    await assert.rejects(open(f('pq'), 'local'));
    assert.deepEqual(await readFile(f('pq')), before);
    await rename(f('pq'), f('moved'));
    assert.throws(() => new MemoryEngine(f('pq')));
    await assert.rejects(open(f('pq'), 'pq'));
    await assert.rejects(stat(f('pq')), { code: 'ENOENT' });
  },
);
