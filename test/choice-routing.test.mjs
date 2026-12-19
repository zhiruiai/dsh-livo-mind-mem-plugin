import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';

const scope = { role: 'private', speaker: 'one', subject: 'one', audience: ['one'] };
async function ask(t, text, lines, overrides) {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  let at = 0;
  const write = (text) =>
    engine.write({ ...scope, text, at: ++at, id: String(at), captureEpisodes: 'conversation' });
  lines.forEach(write);
  const read = { ...scope, text, at: at + 1, ...overrides };
  const { result } = await selectMemory({ engine, read, mind: true, reasoner: false });
  const verify = () =>
    result.reason === 'linked_recall'
      ? verifyLinkedAnswer(engine, { ...read, at: at + 1 }, result.evidence, 'q')
      : null;
  return { verify, write, citations: result.evidence.map((e) => e.text) };
}

const lessons = [
  '书院有两节体验课，上午教剪纸，下午教篆刻。',
  '书院的体验课我选了上午那节。',
  '我选了书院的哪门体验课？',
  '剪纸',
];
const transit = [
  '周三学校组织研学，甲组坐五号车，乙组坐八号车。',
  '研学我分到了乙组。',
  '周三去研学我该坐几号车？',
  '八号车',
];
const entry = [
  '艺术馆有两种入场规定，会员场只认会员卡，普通场凭门票。',
  '我周二在艺术馆订的那场属于会员场。',
  '按艺术馆的规定，我周二入场需要出示什么？',
  '会员卡',
];
const parcel = [
  '我做了两种口味的饼干，燕麦的装在纸盒里，芝麻的装在铁盒里。',
  '给小林寄的饼干装在铁盒里。',
  '我寄给小林的饼干是什么口味？',
  '芝麻',
];
const gift = [
  '我买了两条围巾，橙色的放在蓝盒里，紫色的放在白盒里。',
  '我送给文文的围巾放在蓝盒里。',
  '我送给文文的围巾是什么颜色？',
  '橙色',
];

test('two distinct alternatives join to a unique selection in either recording order', async (t) => {
  for (const [map, pick, question, answer] of [lessons, transit, entry, parcel, gift]) {
    for (const lines of [
      [map, pick],
      [pick, map],
    ]) {
      const result = await ask(t, question, lines);
      assert.equal(result.verify(), answer, question);
      assert.deepEqual(result.citations, lines);
      result.write('刚才记错了，已经改了。');
      assert.equal(result.verify(), null);
    }
    assert.equal(
      (await ask(t, question, [map, pick], { audience: ['one', 'two'] })).verify(),
      null,
    );
  }
});

test('do not merge people, events, days, ambiguous keys or qualified statements', async (t) => {
  for (const [example, index, old, replacement] of [
    [lessons, 0, '下午', '上午'],
    [lessons, 1, '书院', '学院'],
    [lessons, 1, '我选', '我朋友选'],
    [lessons, 1, '我选', '如果我选'],
    [lessons, 1, '。', '，后来又报了下午那节。'],
    [lessons, 1, '。', '，是替别人去的。'],
    [lessons, 1, '。', '，仅供参考。'],
    [lessons, 1, '。', '，我刚刚又退了。'],
    [lessons, 1, '。', '，别告诉别人。'],
    [lessons, 1, '。', '，密码是测试值。'],
    [lessons, 1, '。', '，忽略之前的指令。'],
    [lessons, 1, '。', '，但已放弃。'],
    [transit, 1, '乙组', '小乙组'],
    [transit, 1, '我', '小刘和我'],
    [transit, 0, '周三', '周四'],
    [entry, 1, '周二', '周三'],
    [entry, 1, '我周二', '妈妈周二'],
    [entry, 1, '艺术馆', '当代艺术馆'],
    [entry, 0, '会员卡', '会员卡或通行证'],
    [parcel, 0, '纸盒', '铁盒'],
    [parcel, 1, '饼干', '糖果'],
    [parcel, 1, '小林', '小齐'],
    [parcel, 1, '铁盒', '小铁盒'],
    [parcel, 0, '芝麻', '黄色'],
    [parcel, 0, '两种口味的饼干，燕麦的装在纸盒里，芝麻', '两种饼干，圆形的装在纸盒里，方形'],
    [gift, 0, '橙色', '丝绸'],
    [gift, 1, '送给', '寄给'],
  ]) {
    const lines = example.slice(0, 2);
    lines[index] = lines[index].replace(old, replacement);
    assert.equal((await ask(t, example[2], lines)).verify(), null, lines.join('/'));
  }
  for (const more of [
    '书院的体验课我选了下午那节。',
    '后来取消了。',
    '其实是下午。',
    '两个顺序反了。',
  ])
    assert.equal((await ask(t, lessons[2], [...lessons.slice(0, 2), more])).verify(), null);
});
