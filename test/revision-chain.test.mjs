import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';
import { recoverMemoryAnswer } from '../lib/answer/answer-check.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';
import { responseContext } from '../lib/harness/recall-context.js';

const owner = { role: 'personal', speaker: 'test', subject: 'test', audience: ['test'] };
function memory(t, records) {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  let now = 0;
  const write = (text, at, scope = {}) => {
    now += 1;
    engine.write({
      ...owner,
      id: 'r' + now,
      at: at ?? now,
      text,
      captureEpisodes: 'conversation',
      ...scope,
    });
  };
  records.forEach((s) => write(s));
  async function ask(text, options = {}) {
    const read = { ...owner, text, at: now + 1, ...options };
    const { result } = await selectMemory({ engine, read, mind: true, reasoner: false });
    const verify = () =>
      verifyLinkedAnswer(engine, { ...read, at: now + 1 }, result.evidence, 'current');
    return { result, verify, answer: result.reason === 'linked_recall' ? verify() : null };
  }
  return { write, ask, engine };
}

test('a shared meeting moves to a new entrance, even when the reason repeats the old entrance', async (t) => {
  const before = '我和同学说好在体育馆东门见面。';
  const after = '同学说东门在施工，我们把见面的地点换成了体育馆北门。';
  const s = memory(t, [before, after]);
  const q = '我现在和同学约在体育馆哪个门见面？';
  const latest = await s.ask(q);
  assert.equal(latest.answer, '北门');
  assert.equal(latest.result.evidence.at(-1).text, after);
  s.write('我们又把见面的地点改到了体育馆西门。');
  assert.equal(latest.verify(), null);
  assert.equal((await s.ask(q)).answer, '西门');
});

test('time revisions cannot leak an obsolete value through the explicit fallback', async (t) => {
  const q = '我的集合时间是什么？';
  const quote = '我的集合时间是周五，后来取消了。';
  const data = {
    items: [
      {
        action: 'explicit',
        key: '集合时间',
        value: '周五',
        evidence: [{ id: 'message', at: 1, quote }],
      },
    ],
  };
  assert.doesNotMatch(renderMemoryContext(data, q), /已核对.*周五/u);
  assert.equal(recoverMemoryAnswer('不知道。', q, data), '不知道。');
  const s = memory(t, ['我的集合时间是周四，后来改到了周六。']);
  assert.equal(s.engine.recall({ ...owner, at: 3, text: q }).value, '周六');
  const canceled = memory(t, [quote]);
  const { result } = await canceled.ask(q);
  const visible = responseContext(result, null, new Set(), [], q);
  assert.doesNotMatch(renderMemoryContext(visible, q) ?? '', /答：周五|已核对.*周五/u);
  for (const later of [
    '后来取消了。',
    '我之前说错了。',
    '集合时间待定。',
    '我的集合时间作废了。',
  ]) {
    const revised = memory(t, ['我的集合时间是周五。', later]);
    assert.deepEqual((await revised.ask(q)).result.evidence, [], later);
  }
});

test('a weekday change stays attached to the named activity, without trailing particles', async (t) => {
  const q = '我现在定在周几去给汽车换胎？';
  const old = '我之前说要在周三去给汽车换胎。';
  const update = '我把换汽车轮胎的时间改到周日了。';
  assert.equal((await memory(t, [old, update]).ask(q)).answer, '周日');
  for (const bad of [
    update.replace('汽车', '摩托车'),
    update.replace('我把', '同事把'),
    update.replace('改到', '可能改到'),
  ]) {
    assert.equal((await memory(t, [old, bad]).ask(q)).answer, null, bad);
  }
});

test('a final material is bound to the object whose material actually changed', async (t) => {
  const old = '我给新做的书架选的是松木。';
  const next = '书架的材料改成了榆木。';
  const q = '我最终选了什么木材做书架？';
  const s = memory(t, [old, next]);
  assert.equal((await s.ask(q)).answer, '榆木');
  assert.equal((await s.ask(q.replace('书架', '茶几'))).answer, null);
  for (const other of [
    '书架的颜色改成了灰色。',
    '别人的书架的材料改成了松木。',
    '书架的材料改成了铝合金。',
    '书架的材料改成了榆木或橡木。',
  ]) {
    assert.equal((await memory(t, [old, other]).ask(q)).answer, null, other);
  }
});

test('avoid crossing scopes, taking plans literally or ignoring a withdrawal', async (t) => {
  const old = '我和朋友约在展览馆南门集合。';
  const moved = '我们把集合地点改到了展览馆西门。';
  const q = '我现在和朋友约在展览馆哪个门集合？';
  for (const records of [
    [old, moved, '取消了。'],
    [old, moved, '我们另约了时间和地点。'],
    [old, '我们准备把集合地点改到了展览馆西门。'],
    [old, moved.replace('展览馆', '图书馆')],
    [old, moved.replace('我们', '同学')],
    [old.replace('朋友', '同学'), moved],
    [old, '如果下雨，' + moved],
    [old, '不要再提展览馆。', moved],
    [old, moved, '我们把集合地点改到了展览馆北门还是南门？'],
  ])
    assert.equal((await memory(t, records).ask(q)).answer, null, records.join(' / '));
  const s = memory(t, [old, moved]);
  assert.equal((await s.ask(q)).answer, '西门');
  assert.equal((await s.ask(q, { audience: ['test', 'other'] })).answer, null);
  assert.equal((await s.ask(q.replace('现在', '最初'))).answer, null);
  s.write('我们把集合地点改到了展览馆东门。', 2);
  assert.equal((await s.ask(q)).answer, null);
});

test('long unrelated history before a change is harmless but an inaccessible later row vetoes it', async (t) => {
  const s = memory(
    t,
    Array.from({ length: 75 }, (_, i) => '漫画日记的第' + i + '页画满了。'),
  );
  s.write('我和朋友约在展览馆南门集合。');
  s.write('我们把集合地点改到了展览馆西门。');
  const q = '我现在和朋友约在展览馆哪个门集合？';
  const prior = await s.ask(q);
  assert.equal(prior.answer, '西门');
  s.write('当我说「另约」时，请先列要点。');
  assert.equal(prior.verify(), null);
  assert.deepEqual((await s.ask(q)).result.evidence, []);
});

test('a recount must match the project, action, item and unit before replacing a count', async (t) => {
  const before = '我这次给展览准备了十二枚徽章。';
  const after = '我刚又清点了一遍，给展览准备的徽章实际是十五枚，之前数错了。';
  const q = '我这次给展览实际准备了多少枚徽章？';
  const s = memory(t, [before, after]);
  const latest = await s.ask(q);
  assert.equal(latest.answer, '十五枚');
  assert.equal(latest.result.evidence.at(-1).text, after);
  assert.equal((await s.ask(q.replace('枚', '盒'))).answer, null);
  for (const bad of [
    after.replace('展览', '年会'),
    after.replace('准备', '购买'),
    after.replace('徽章', '奖牌'),
    after.replace('十五枚', '十五盒'),
    after.replace('实际是', '可能是'),
    after.replace('给展览', '同事给展览'),
  ]) {
    assert.equal((await memory(t, [before, bad]).ask(q)).answer, null, bad);
  }
});

test('a recurring class can change weekday without changing owner or frequency', async (t) => {
  const q = '我的舞蹈课现在是每周几？';
  const first = '我的舞蹈课定在每周一下午。';
  const moved = '老师把我的舞蹈课改到每周四上午了。';
  const current = memory(t, [first, moved]);
  const hit = await current.ask(q);
  assert.equal(hit.answer, '周四');
  assert.equal(hit.result.evidence[0].text, moved);
  current.write('刚才的调整取消了。');
  assert.equal(hit.verify(), null);
  for (const update of [
    moved.replace('我的', '同学的'),
    moved.replace('每周', '本周'),
    moved.replace('改到', '可能改到'),
    moved.replace('舞蹈', '美术'),
  ])
    assert.equal((await memory(t, [first, update]).ask(q)).answer, null, update);
});

test('a change of color must match both the article and its part', async (t) => {
  const q = '我的旅行背包最后选了什么颜色的肩带？';
  const first = '我给旅行背包选了灰色肩带。';
  const next = '我刚跟店家确认了，旅行背包的肩带改用深蓝色。';
  const current = memory(t, [first, next]);
  assert.equal((await current.ask(q)).answer, '深蓝色');
  for (const bad of [
    next.replace('肩带', '拉链'),
    next.replace('深蓝色', '深蓝色或红色'),
    next.replace('改用', '想改用'),
  ])
    assert.equal((await memory(t, [first, bad]).ask(q)).answer, null, bad);
});

test('a group event binds the venue and entrance across a notice', async (t) => {
  const q = '春季研学现在约在植物园哪个门集合？';
  const old = '春季研学，大家约好在植物园北门集合。';
  const moved = '收到老师通知，春季研学的集合地点改成了植物园西门。';
  const current = memory(t, [old, moved]);
  assert.equal((await current.ask(q)).answer, '西门');
  for (const bad of [
    moved.replace('春季研学', '春季郊游'),
    moved.replace('植物园', '博物馆'),
    moved.replace('改成了', '拟改成'),
  ])
    assert.equal((await memory(t, [old, bad]).ask(q)).answer, null, bad);
});

test('a routine mention does not rename a pet or establish a second name', async (t) => {
  const q = '我家的小猫叫什么名字？';
  const first = '我家那只小猫叫雪团。';
  const s = memory(t, [first, '早上我常带小猫去院子晒太阳。']);
  const hit = await s.ask(q);
  assert.equal(hit.answer, '雪团');
  s.write('我家另一只小猫叫松子。');
  assert.equal(hit.verify(), null);
  assert.equal((await memory(t, [first, '现在不叫这个名字了。']).ask(q)).answer, null);
  assert.equal((await memory(t, ['朋友家那只小猫叫雪团。']).ask(q)).answer, null);
});

test('the last completed move determines the entrance for collecting an item', async (t) => {
  const old = '我把手推车停在北门那排车架上了，挨着便利店。';
  const next = '北门维修不让停车，我就把手推车推到西门锁好了。';
  const q = '这会儿我该去哪个门找手推车？';
  const s = memory(t, [old, next]);
  const hit = await s.ask(q);
  assert.equal(hit.answer, '西门');
  assert.equal(hit.result.evidence[0].text, next);
  s.write('我把手推车挪到一号门了。');
  assert.equal(hit.verify(), null);
  assert.equal((await s.ask('我现在去哪个门取手推车？')).answer, '一号门');
  s.write('我又把它推到二号门了。');
  assert.equal((await s.ask(q)).answer, null);
  for (const other of [
    next.replace('我就把', '朋友把'),
    next.replace('我就把', '我打算把'),
    next.replace('手推车', '手推车的轮子'),
    next.replace('西门', '西门或南门'),
    next.replace('手推车', '另一辆手推车'),
  ])
    assert.equal((await memory(t, [old, other]).ask(q)).answer, null, other);
  assert.equal((await s.ask('我原来去哪个门取手推车？')).answer, null);
});

test('a later implicit change prevents replay of a previously verified visit or location', async (t) => {
  for (const [q, previous, changes] of [
    ['师傅约的什么时候来修窗户？', ['修窗户的师傅说周四下午过来。','师傅刚来电话，修窗户改到周六上午了。'],
      ['周六不来了。', '时间改到周日。', '我又换了时间。', '我刚接到通知，周六不来了。']],
    ['我去哪个门找自行车？', ['我把自行车停在东门。','我把自行车推到南门了。'],
      ['我已经把它搬回东门了。', '我把那辆车搬到西门了。']],
  ]) {
    for (const change of changes) {
      const s = memory(t, previous);
      const hit = await s.ask(q);
      assert.ok(hit.answer);
      s.write(change);
      assert.equal(hit.verify(), null, change);
      assert.equal((await s.ask(q)).answer, null, change);
    }
  }
});

test('a revised visit binds the same person and task and preserves the full time slot', async (t) => {
  const old = '装窗帘的师傅说周一上午过来，到时候得留个人在家。';
  const next = '师傅刚来电，装窗帘改到周三下午了。';
  const q = '师傅最后定的什么时候来装窗帘？';
  const s = memory(t, [old, next]);
  const hit = await s.ask(q);
  assert.equal(hit.answer, '周三下午');
  assert.equal((await memory(t, [old, next.replace('来电', '来电话')]).ask(q)).answer, '周三下午');
  assert.equal(hit.result.evidence[0].text, next);
  s.write('这次预约取消了。');
  assert.equal(hit.verify(), null);
  for (const other of [
    next.replace('师傅', '同事'),
    next.replace('装窗帘', '修窗帘'),
    next.replace('改到', '有可能改到'),
    next.replace('周三下午', '周三下午或晚上'),
  ])
    assert.equal((await memory(t, [old, other]).ask(q)).answer, null, other);
  const tied = memory(t, [old]);
  tied.write(next, 1);
  assert.equal((await tied.ask(q)).answer, null);
});
