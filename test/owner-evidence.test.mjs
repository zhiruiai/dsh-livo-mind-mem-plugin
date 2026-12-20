import test from 'node:test';
import assert from 'node:assert/strict';
import { ownerEvidence } from '../lib/language/owner-evidence.js';

const records = (...texts) => texts.map((value, i) => ({ at: i + 1, id: 'r' + i, value }));
const answer = (q, ...texts) => ownerEvidence(q, records(...texts))?.answer;

test('a named item belongs to the speaker, not the last person mentioned', () => {
  const q = '我家的智能音箱叫什么？';
  const own = '我给家里的智能音箱取名叫山竹。';
  const other = '朋友把她家的智能音箱叫作青柠。';
  for (const rows of [records(own, other, q), records(other, own)]) {
    const result = ownerEvidence(q, rows);
    assert.equal(result.answer, '山竹');
    assert.deepEqual(
      result.evidence,
      rows.filter((r) => r.value === own),
    );
    assert.deepEqual(result.anchors, ['智能音箱']);
    assert.equal(result.includeSince, result.evidence[0].at);
  }
  assert.equal(answer('我的平板电脑的名字是什么？', '我给我的平板电脑起名为“橙子”。'), '橙子');
  for (const wrong of [
    '朋友家的智能音箱叫梨子。',
    '我给室友的智能音箱取名叫木瓜。',
    '我家的智能音箱可能叫橘子。',
    '我家的智能音箱叫橘子吗？',
    '我家的智能音箱叫橘子或芒果。',
  ])
    assert.equal(answer(q, wrong), undefined, wrong);
  for (const changed of [
    '后来改叫橙子了。',
    '现在叫新月。',
    '我说错了。',
    '我撤回刚才的说法。',
    '不要再提智能音箱的名字。',
    '朋友说我的智能音箱叫柚子。',
    '我家智能音箱叫青柠。',
    '朋友把她家的智能音箱叫作青柠，我的也改名了。',
  ])
    assert.equal(ownerEvidence(q, records(own, changed)), 'conflict', changed);
  assert.equal(answer('我朋友家的智能音箱叫什么？', own), undefined);
  for (const tail of ['只是举例', '才怪', '是假的', '可能吧', '是假设', '又改名', '开玩笑', '而已'])
    assert.equal(answer(q, own.slice(0, -1) + tail), undefined, tail);
  assert.equal(answer(q, own, '我给我的平板电脑取名叫春风。'), '山竹');
});

test('a routine or accessory change preserves a name, a rename or second pet invalidates it', () => {
  const q = '我家猫叫什么？';
  const first = '我家的小猫叫汤圆，每天都要去阳台晒太阳。';
  const supplies = '周末我给它换了猫砂盆。';
  assert.equal(answer(q, first, supplies), '汤圆');
  for (const change of [
    '我给它换了个新名字。',
    '我给它取了新名字。',
    '以后都叫芝麻。',
    '以后叫小秋了。',
    '我又养了一只猫，叫点点。',
    '其实刚才说错了。',
  ]) assert.equal(answer(q, first, supplies, change), undefined, change);
  assert.equal(answer(q, '我家的小猫叫汤圆，每天都要叫它小贝。'), undefined);
  assert.equal(answer(q, '我家的小猫叫汤圆，每天都要去玩，后来改叫小秋。'), undefined);
  assert.equal(answer(q, '邻居家的小猫叫汤圆，每天都要去阳台晒太阳。'), undefined);
});

test('implicit changes of commuting mode invalidate the old answer', () => {
  for (const change of ['现在坐地铁了。', '改为骑自行车。', '后来换了交通方式。'])
    assert.equal(
      ownerEvidence('我一般怎么上班？', records('我平时开车去上班。', change)),
      'conflict',
    );
});

test('commuting binds speaker, direction and habitual transport', () => {
  const q = '我一般怎么去上班？';
  const own = '我上下班通常骑自行车。';
  const other = '楼下的邻居小田上班都是坐公交车。';
  assert.equal(answer(q, own, other), '骑自行车');
  assert.equal(answer('我平时怎么上学？', '我平时坐地铁去上学。'), '坐地铁');
  for (const wrong of [
    other,
    '我下班通常骑自行车。',
    '我偶尔骑自行车去上班。',
    '我上班以前通常坐地铁。',
    '我一般坐公交车送孩子上学。',
    '我上班通常骑车或步行。',
  ])
    assert.equal(answer(q, wrong), undefined, wrong);
  for (const changed of [
    '我不再骑车了。',
    '我现在改坐地铁了。',
    '我上班通常坐地铁。',
    '后来变了。',
    '我可能不骑车上班了。',
  ])
    assert.equal(ownerEvidence(q, records(own, changed)), 'conflict', changed);
});

test('food preferences retain the object and distinguish liking from frequency', () => {
  const q = '我吃馄饨最爱加什么？';
  const own = '我平常点馄饨最爱加的是紫菜。';
  assert.equal(answer(q, own, '我最爱喝咖啡。'), '紫菜');
  assert.equal(answer(q, own, '同桌点馄饨最爱加的是香菜。'), '紫菜');
  assert.equal(answer('我喝咖啡最喜欢放什么？', '我喝咖啡时最爱放牛奶。'), '牛奶');
  for (const wrong of [
    '我点米粉最爱加的是紫菜。',
    '我点馄饨最常加的是紫菜。',
    '我煮馄饨最爱加紫菜。',
    '我点馄饨最爱加的是紫菜和虾皮。',
    '我朋友点馄饨最爱加紫菜。',
    '我点馄饨最爱加的是不确定。',
  ])
    assert.equal(answer(q, wrong), undefined, wrong);
  for (const changed of [
    '其实我最喜欢加香菜。',
    '我不再加紫菜了。',
    '我点馄饨最爱加虾皮。',
    '刚才是举例。',
  ])
    assert.equal(ownerEvidence(q, records(own, changed)), 'conflict', changed);
});
