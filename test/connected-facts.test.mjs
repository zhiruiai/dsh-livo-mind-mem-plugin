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

test('a person can be named through a unique relationship and an exact event role', async t => {
  const show = '我在春季演出的伴奏席看到了熟人，弹钢琴的是我大学室友。';
  const names = '我大学室友叫叶晓，高中室友叫罗洋。';
  const ask = '那次春季演出是谁在现场弹钢琴？';
  const linked = await store(t, names, show).ask(ask);
  assert.equal(linked.answer, '叶晓');
  assert.deepEqual(linked.citations, [names, show]);
  const different = '那次年会结束后的婚礼上，主持的是我大学室友。';
  assert.equal((await store(t,names,different).ask('那次年会是谁主持？')).answer,null);
  for (const rows of [
    [show, names.replace('大学', '初中')],
    [show.replace('弹钢琴', '弹吉他'), names],
    [show.replace('春季演出', '冬季演出'), names],
    [show.replace('我大学', '她大学'), names],
    [show, names.replace('高中', '大学')],
    [show, names, '我另一位大学室友叫苏荔。'],
    [show, names, '刚才说错人了。'],
  ]) assert.equal((await store(t, ...rows).ask(ask)).answer, null);
});

test('an event action identifies one duty holder regardless of clause order', async (t) => {
  const list = '剧团这次由孙晴负责服装，陈音负责灯光。';
  const show = '演出散场后，负责灯光的人拿走钥匙，负责服装的人去换衣服。';
  const ask = '演出散场后谁拿走钥匙？';
  const s = store(t, list, show);
  const linked = await s.ask(ask);
  assert.equal(linked.answer, '陈音');
  assert.deepEqual(linked.citations, [list, show]);
  assert.equal((await s.ask('演出散场后谁去换衣服？')).answer, '孙晴');
  const past = show.replace('拿走', '拿走了');
  assert.equal((await store(t, list, past).ask(ask)).answer, '陈音');
  s.write('另外还有人负责灯光。');
  assert.equal(linked.verify(), null);
  for (const rows of [
    [list, show.replace('去换衣服', '也拿走钥匙')],
    [list, show.replace('去换衣服', '拿走了钥匙')],
    [list, show.replace('服装', '灯光')],
    [list, show.replace('演出', '电影')],
    [list, show.replace('灯光', '舞台灯光')],
    [list, show.replace('人拿走', '人让小胡拿走')],
    ['假如' + list, show],
    ['她的' + list, show],
    [list.replace('陈音', '陈音将'), show],
    [list.replace('孙晴', '陈音'), show],
    [list.replace('服装', '灯光'), show],
    [list.replace('灯光', '密码'), show.replace('灯光', '密码')],
    [list, show, '刚才说错人了。'],
    [list, show, '演出散场后，负责服装的人拿走了钥匙。'],
    [list, past, '拿走钥匙的还有别人。'],
  ]) assert.equal((await store(t, ...rows).ask(ask)).answer, null, rows.join('/'));
});

test('a roster scoped to a different occasion cannot identify a duty holder', async (t) => {
  const list = '摄影展这次由张三负责灯光，李四负责服装。';
  const event = '婚礼结束后，负责灯光的人拿走钥匙。';
  const ask = '婚礼结束后谁拿走钥匙？';
  assert.equal((await store(t, list, event).ask(ask)).answer, null);
  for (const scope of ['婚礼', ''])
    assert.equal((await store(t, list.replace('摄影展', scope), event).ask(ask)).answer, '张三');
});

test('the full ordinal and participant type bind an action at the requested occasion', async (t) => {
  const list = '我家亲戚中，第一位嘉宾叫叶达，第二位嘉宾叫沈星。';
  const event = '第二位嘉宾在茶话会上唱了歌。';
  const ask = '在茶话会上唱歌的嘉宾是谁？';
  const linked = await store(t, event, list).ask(ask);
  assert.equal(linked.answer, '沈星');
  assert.deepEqual(linked.citations, [event, list]);
  for (const rows of [
    [list, event.replace('第二', '第三')],
    [list, event.replace('嘉宾', '评委')],
    [list, event.replace('茶话会', '音乐会')],
    [list, event.replace('唱了歌', '唱了歌剧')],
    [list, event.replace('唱', '没唱')],
    [list.replace('第一', '第二'), event],
    [list.replace('沈星', '沈星吧'), event],
    [list, event, '第一位嘉宾在茶话会上也唱了歌。'],
  ]) assert.equal((await store(t, ...rows).ask(ask)).answer, null, rows.join('/'));
});

test('a reported defect identifies the owner of that exact borrowed item', async (t) => {
  const owners = '这次我借了同事宁宁的脚架、同事罗安的相机和同事林青的画板。';
  const note = '旅行回来，我擦相机时发现它的镜头裂了，得跟主人说一声。';
  const ask = '我得跟谁说镜头裂了？';
  const s = store(t, owners, note);
  const linked = await s.ask(ask);
  assert.equal(linked.answer, '罗安');
  assert.deepEqual(linked.citations, [owners, note]);
  assert.equal((await s.ask('我得跟谁说镜头松了？')).answer, null);
  s.write('相机还借了林青的。');
  assert.equal(linked.verify(), null);
  for (const rows of [
    [owners.replace('画板', '相机'), note],
    [owners.replace('相机', '旧相机'), note],
    [owners.replace('罗安', '小李或罗安'), note],
    [owners, note.replace('主人', '老师')],
    [owners, note.replace('我擦', '他擦')],
    [owners, note.replace('裂了', '可能裂了')],
    [owners, note, '我说错人了。'],
  ]) assert.equal((await store(t, ...rows).ask(ask)).answer, null, rows.join('/'));
});

test('accompanying a relative binds the action to my own family directory', async (t) => {
  const event = '我请表姐去买花，自己陪堂姐在医院排队挂号。';
  const list = '亲戚总把她俩叫混，我表姐叫阿华，堂姐叫周梅。';
  const ask = '我陪谁去挂号了？';
  const linked = await store(t, event, list).ask(ask);
  assert.equal(linked.answer, '周梅');
  assert.deepEqual(linked.citations, [event, list]);
  assert.equal((await store(t, list, '我陪表姐去挂号了。').ask(ask)).answer, '阿华');
  for (const rows of [
    [event, list.replace('我表姐', '他表姐')],
    [event, list.replace('堂姐', '表姐')],
    [event, list.replace('堂姐', '大堂姐')],
    [event.replace('自己陪', '她陪'), list],
    [event.replace('挂号', '缴费'), list],
    [event, list, '我还陪表姐去挂号了。'],
    [event, list, '我还有一个堂姐叫宋薇。'],
  ]) assert.equal((await store(t, ...rows).ask(ask)).answer, null, rows.join('/'));
});

test('a correction can revoke the person without repeating the action or object', async (t) => {
  const name = '我的姐姐叫小青。';
  const event = '我陪姐姐去体检。';
  const note = '我洗水壶时发现它的左边漏水，得跟主人说一声。';
  for (const [first, second, ask, person, correction] of [
    [name, event, '我陪谁去体检？', '小青', '其实陪的是小红。'],
    [name, event, '我陪谁去体检？', '小青', '去的不是小青。'],
    [name, event, '我陪谁去体检？', '小青', '陪的人是小红。'],
    ['我借了小王的水壶。', note, '我得跟谁说左边漏水？', '小王', '那东西不是小王的。'],
  ]) {
    const s = store(t, first, second);
    const linked = await s.ask(ask);
    assert.equal(linked.answer, person);
    s.write(correction);
    assert.equal(linked.verify(), null, correction);
    assert.equal((await s.ask(ask)).answer, null, correction);
  }
});

test('a second job identifies the worker through the first job and its exact object', async (t) => {
  const event = '给我家装吊灯的师傅临走时顺手修好了电风扇。';
  const list = '我找到施工单了，浴柜是李闻师傅装的，吊灯是毛云师傅装的。';
  const ask = '谁帮我修的电风扇？';
  const s = store(t, list, event);
  const linked = await s.ask(ask);
  assert.equal(linked.answer, '毛云');
  assert.deepEqual(linked.citations, [list, event]);
  assert.equal((await s.ask('谁帮我装的电风扇？')).answer, null);
  for (const rows of [
    [event, list.replace('毛云师傅装', '毛云师傅拆')],
    [event, list.replace('浴柜', '吊灯')],
    [event, list.replace('吊灯', '旧吊灯')],
    [event, list.replace('毛云', '他俩')],
    [event.replace('我家', '邻居家'), list],
    [event.replace('顺手', '请别人'), list],
    [event.replace('修好了', '想修'), list],
    [event, list, '后来才发现其实是另一位师傅。'],
  ]) assert.equal((await store(t, ...rows).ask(ask)).answer, null, rows.join('/'));
});

test('a service qualifier or item description does not establish a person', async (t) => {
  const work = '给我维修冰箱的师傅顺手修好了空调。';
  const note = '我洗水壶时发现它的左边漏水，得跟主人说一声。';
  assert.equal((await store(t, work, '冰箱是师傅免费维修的。').ask('谁帮我修的空调？')).answer, null);
  for (const description of ['免费', '上门', '周一', '需要', '预约', '付费']) {
    const job = '冰箱是' + description + '维修的';
    for (const row of [job + '。', '我找到施工单了，' + job + '，电脑是小胡维修的。'])
      assert.equal((await store(t, work, row).ask('谁帮我修的空调？')).answer, null, row);
  }
  for (const description of ['蓝色', '浅蓝色', '玻璃', '小号', '老式']) {
    const loan = '我借了' + description + '的水壶';
    for (const row of [loan + '。', loan + '和小胡的茶杯。'])
      assert.equal((await store(t, note, row).ask('我得跟谁说左边漏水？')).answer, null, row);
  }
});

test('only the proprietor who promised this exact favor is identified', async (t) => {
  const promise = '我家附近开了两家店，琴店老板答应替我留一下琴谱。';
  const list = '刚跟朋友聊了会儿，才知道李宏开的是琴店，程刚开的是书店。';
  const ask = '谁答应帮我留琴谱？';
  const s = store(t, promise, list);
  const linked = await s.ask(ask);
  assert.equal(linked.answer, '李宏');
  assert.deepEqual(linked.citations, [promise, list]);
  assert.equal((await s.ask('谁答应帮我买琴谱？')).answer, null);
  assert.equal((await s.ask(ask, { audience: ['one', 'two'] })).answer, null);
  for (const rows of [
    [promise.replace('老板', '店员'), list],
    [promise.replace('老板', '老板娘'), list],
    [promise, list, '书店老板也答应帮我留琴谱。'],
    [promise.replace('替我', '替他'), list],
    [promise.replace('答应', '或许会答应'), list],
    [promise, list.replace('琴店', '钢琴店')],
    [promise, list.replace('书店', '琴店')],
    [promise, list.replace('李宏开', '李宏去')],
    [promise, list, '我家旁边的书店老板也答应替我留琴谱。'],
  ]) assert.equal((await store(t, ...rows).ask(ask)).answer, null, rows.join('/'));
});

test('a gift from a singles winner binds to the winning player in the same round', async (t) => {
  const event = '我在校运会上当志愿者，半决赛获胜的那位赛后送了我一本杂志。';
  const result = '我记得那场半决赛是单打，最后唐红以三局比两局战胜了赵蕾。';
  const ask = '送我杂志的人是谁？';
  const linked = await store(t, event, result).ask(ask);
  assert.equal(linked.answer, '唐红');
  assert.deepEqual(linked.citations, [event, result]);
  for (const rows of [
    [event, result.replace('半决赛', '决赛')],
    [event, result.replace('单打', '双打')],
    [event, result.replace('三局', '一局')],
    [event, result.replace('战胜了', '输给了')],
    [event, result.replace('唐红', '赵蕾')],
    [event, result.replace('唐红', '好像唐红')],
    [event.replace('获胜', '落败'), result],
    [event.replace('送了我', '借了我'), result],
    [event, result, '我记得还有一场半决赛。'],
  ]) assert.equal((await store(t, ...rows).ask(ask)).answer, null, rows.join('/'));
});
