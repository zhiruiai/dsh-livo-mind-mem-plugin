import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';

const user = { role: 'reader', subject: 'Lin', audience: ['Lin'], speaker: 'Lin' };
const read = { ...user, at: 20 };
const write = (db, at, text, extra) =>
  db.write({ ...user, at, id: String(at), text, captureEpisodes: 'conversation', ...extra });
const erase = (db, key) => db.forget({ ...user, id: 'remove', key, at: 12 });
const quotes = (db) => db.listObservations(read, 'passage').map(({ value }) => value);

test('opt-in targeted erasure preserves an independently supported field and its original citation', (t) => {
  const db = new MemoryEngine(':memory:', { retainIndependentQuotes: true });
  t.after(() => db.close());
  write(db, 1, '我的昵称是阿春。');
  write(db, 2, '我的时区是上海。');
  assert.deepEqual(quotes(db), ['我的时区是上海。', '我的昵称是阿春。']);
  erase(db, '昵称');
  assert.deepEqual(quotes(db), ['我的时区是上海。']);
  assert.equal(db.recall({ ...read, text: '我的时区是什么？' }).value, '上海');
});

test('old aliases, transferred values, reported speech and compound sources cannot survive as independent quotes', (t) => {
  const db = new MemoryEngine(':memory:', { retainIndependentQuotes: true });
  t.after(() => db.close());
  write(db, 1, 'My name is Nova.');
  write(db, 2, 'My name is Iris.');
  write(db, 3, '我的编辑器是ＮＯＶＡ。');
  write(db, 4, '我的时区是昵称。');
  write(db, 5, 'My nickname is Lily.');
  write(db, 6, 'I saw Iris on a poster.');
  write(db, 7, 'My language is Swedish. My name was Iris.', {
    facts: [{ key: 'language', value: 'Swedish', quote: 'My language is Swedish.' }],
  });
  db.importDialogue({ ...user, at: 8, id: 'chat', text: 'Anna: Who sent this?\nJohn: Iris.' });
  write(db, 9, '我的所在地是杭州。');
  assert.ok(quotes(db).includes('我的时区是昵称。'));
  erase(db, '姓名');
  assert.deepEqual(quotes(db), ['我的所在地是杭州。']);
  assert.deepEqual(db.listObservations({ ...read, asOf: 1 }), []);
});

test('retention fails closed for ambiguous sources, unknown or missing targets, and bulk erasure', () => {
  for (const [key, options, names] of [
    ['name', {}, {}],
    ['name', { retainIndependentQuotes: 'false' }, {}],
    [
      'name',
      { retainIndependentQuotes: true },
      {
        facts: [
          { key: 'name', value: 'Iris' },
          { key: 'alias', value: 'Iris' },
        ],
      },
    ],
    ['name', { retainIndependentQuotes: true }, { captureEpisodes: undefined }],
    ['name', { retainIndependentQuotes: true, observationLimit: 1 }, {}],
    ['editor', { retainIndependentQuotes: true }, {}],
    [undefined, { retainIndependentQuotes: true }, {}],
  ]) {
    const db = new MemoryEngine(':memory:', options);
    try {
      write(db, 1, 'My name is Iris.', names);
      write(db, 2, 'My language is Polish.');
      assert.equal(quotes(db)[0], 'My language is Polish.');
      erase(db, key);
      assert.deepEqual(quotes(db), []);
      assert.ok(!db.listStates(read).some((r) => r.key === 'alias'));
    } finally {
      db.close();
    }
  }
});

test('related locations and stale raw memories stay erased while another project setting survives', (t) => {
  const db = new MemoryEngine(':memory:', { retainIndependentQuotes: true });
  t.after(() => db.close());
  write(db, 1, '我的编辑器是Vim。');
  write(db, 2, '我的时区是上海。');
  write(db, 3, '我的所在地是杭州。');
  write(db, 4, '昨天我在杭州买了一把折扇。');
  assert.equal(quotes(db).length, 4);
  assert.equal(erase(db, 'location').deleted, 3);
  assert.deepEqual(quotes(db), ['我的编辑器是Vim。']);
  assert.equal(erase(db, 'location').duplicate, true);
  assert.equal(write(db, 5, '我的所在地是杭州。').stored, 0);
  assert.equal(write(db, 6, '昨天我在杭州买了一把折扇。').stored, 0);
  assert.equal(write(db, 13, '我的所在地是武汉。').stored, 1);
  assert.deepEqual(quotes(db), ['我的所在地是武汉。', '我的编辑器是Vim。']);
});
