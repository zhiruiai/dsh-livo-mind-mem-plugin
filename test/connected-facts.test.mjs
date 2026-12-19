import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';

const scope = { role: 'private', subject: 'one', speaker: 'one', audience: ['one'] };
function store(t, ...lines) {
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  let now = 0;
  const write = (text) =>
    db.write({ ...scope, at: ++now, id: 'm' + now, text, captureEpisodes: 'conversation' });
  lines.forEach(write);
  return {
    write,
    async ask(text, overrides = {}) {
      const read = { ...scope, text, at: now + 1, ...overrides };
      const { result } = await selectMemory({ engine: db, read, mind: true, reasoner: false });
      const verify = () =>
        result.reason === 'linked_recall'
          ? verifyLinkedAnswer(db, { ...read, at: now + 1 }, result.evidence, 'current')
          : null;
      return { answer: verify(), verify, citations: result.evidence.map((e) => e.text) };
    },
  };
}
const a = '我周末去学木刻的地方叫青山工坊。';
const b = '艺术中心里的青山工坊在四楼，画室在二楼。';
const q = '我上木刻课得去几楼？';

test('a bare floor change, cancellation or conflicting assignment blocks a two-hop answer', async (t) => {
  for (const correction of ['其实在二楼。', '后来停课了。', '不对，六楼。', '现在在五楼。'])
    assert.equal((await store(t, a, b, correction).ask(q)).answer, null, correction);
  for (const roster of [
    '今天同学们分工，阿东负责接待。',
    '今天同事们分工，小孟将负责接待。',
    '阿东曾负责接待。',
  ])
    assert.equal(
      (await store(t, roster, '我把雨伞借给了今天负责接待的那位同事。').ask('我把雨伞借给谁了？'))
        .answer,
      null,
      roster,
    );
});

test('a weekday correction binds the named event, including a correction of an earlier mistake', async (t) => {
  const old = '我之前说合唱排练定在周六上午。';
  const change = '我把星期记岔了，合唱排练其实是周日下午。';
  const question = '合唱排练定在星期几？';
  const s = store(t, old, change);
  assert.equal((await s.ask(question)).answer, '周日');
  for (const other of [
    change.replace('合唱排练', '舞蹈排练'),
    change.replace('其实是', '可能是'),
    change + '后来取消了。',
  ])
    assert.equal((await store(t, old, other).ask(question)).answer, null);
  s.write('不对，是周二。');
  assert.equal((await s.ask(question)).answer, null);
});

test('unrelated older observations do not erase a recent calculation, a later debit invalidates it', async (t) => {
  const ask = '我的柜子里还剩多少本杂志？';
  const start = '我的柜子里原来有24本杂志。';
  const debit = '我取走了其中九本，剩下的都还在柜子里。';
  const older = Array.from({ length: 75 }, (_, i) => '昨晚的绘画日记已经写到第' + i + '页了。');
  const s = store(t, ...older, start, debit);
  const first = await s.ask(ask);
  assert.equal(first.answer, '15本');
  assert.deepEqual(first.citations, [start, debit]);
  s.write('后来我又取走了一本。');
  assert.equal(first.verify(), null);
  assert.equal((await s.ask(ask)).answer, null);
  const past = store(t, '我的柜子里还有另一本杂志。', start, debit);
  assert.equal((await past.ask(ask)).answer, null);
});

test('a second fact must bind to the same place, even if another floor is mentioned last', async (t) => {
  const s = store(t, a, b);
  const first = await s.ask(q);
  assert.equal(first.answer, '四楼');
  assert.deepEqual(first.citations, [a, b]);
  assert.equal((await s.ask(q, { audience: ['one', 'two'] })).answer, null);
  s.write('青山工坊搬到七楼了。');
  assert.equal(first.verify(), null);
  assert.equal((await s.ask(q)).answer, null);
});

test('name resolution uses full labels, independent of order, and refuses a second interpretation', async (t) => {
  const named = '我在溪谷学堂学书法。';
  const location = '琴房在三楼，溪谷学堂在五层。';
  const query = '我上书法课要去几层？';
  assert.equal((await store(t, location, named).ask(query)).answer, '五层');
  for (const rows of [
    [a, b.replace('青山工坊', '小青山工坊')],
    [a, b.replace('青山工坊', '青山工坊分店')],
    [a, b.replace('在四', '可能在四')],
    [a.replace('我', '同事'), b],
    [a, b, '我又换了地方。'],
    [a, b, '我去学木刻的地方叫小溪教室。'],
    [a, b, '之前说错了。'],
    [a, b, '不要再说青山工坊。'],
    [a, '如果青山工坊在六楼，画室在二楼。'],
    [a, '青山工坊在四楼，青山工坊在五楼。'],
    [a, '青山工坊在四楼，后来搬了。'],
  ])
    assert.equal((await store(t, ...rows).ask(q)).answer, null, rows.join('/'));
});
test('the same task joins a loan or handoff to a single named person in a roster', async (t) => {
  const list = '今天同事们分工，阿圆负责接待，小明负责摄影。';
  const note = '我把雨伞借给了今天负责接待的那位同事。';
  const ask = '我把雨伞借给谁了？';
  const s = store(t, list, note);
  assert.equal((await s.ask(ask)).answer, '阿圆');
  assert.equal((await s.ask(ask.replace('雨伞', '雨衣'))).answer, null);
  for (const [roster, link] of [
    [list.replace('摄影', '接待'), note],
    [list, note.replace('借', '交')],
    [list, note.replace('今天', '明天')],
    [list.replace('阿圆', '我和阿圆'), note],
    [list.replace('负责接待', '可能负责接待'), note],
  ])
    assert.equal((await store(t, roster, link).ask(ask)).answer, null);
});
