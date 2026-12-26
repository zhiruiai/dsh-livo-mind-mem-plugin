import test from 'node:test';
import assert from 'node:assert/strict';
import { conditionalLookup } from '../lib/retrieval/conditional-recall.js';
import { neighbourhood, pairedAssignments } from '../lib/retrieval/neighbourhood.js';
import { sameEvent, sharedClues } from '../lib/retrieval/evidence-pair.js';
import { linkedNeighbours } from '../lib/retrieval/linked-neighbours.js';

const archive = (lines) =>
  [...lines, ...Array.from({ length: 80 }, (_, i) => '商场有第' + i + '号店铺。')].map(
    (value, at) => ({ value, at, key: String(at), id: String(at) }),
  );

test('two assignment questions do not assert a condition', () => {
  const q = '沙盘模型归谁保管，放在哪个房间？';
  assert.equal(conditionalLookup(q), undefined);
  for (const prefix of ['当无人值班时', '若管理员没来', '根据规定'])
    assert.ok(conditionalLookup(prefix + q));
  assert.ok(conditionalLookup('档案室无人值班，借阅卡放在哪里？'));
});

test('parallel labels carry a final rerouting across four records, in either input order', async () => {
  const q = '春季展会我拿到什么颜色的胸牌，最后应该走几号门？';
  const rows = archive([
    '春季展会上，我买的是全天票，小新用的是午后票。',
    '春季展会全天票换橙色胸牌，午后票换蓝色胸牌。',
    '橙色胸牌从四号门出场，蓝色胸牌从五号门出场。',
    '四号门修路改走六号门，五号门照常通行。',
  ]);
  const config = { model: 'fixture', url: 'http://127.0.0.1:1' };
  for (const view of [rows, rows.toReversed()])
    assert.deepEqual((await linkedNeighbours(q, view, config))?.evidence, rows.slice(0, 4));
  const clues = sharedClues(q, '');
  for (const value of ['四号门通行，五号门关闭。', '另外一场春季展会也发胸牌。'])
    assert.equal(pairedAssignments(q, clues, [...rows, { value, at: 130 }]), undefined);
  assert.equal(pairedAssignments(q, clues, [rows[0], ...rows.slice(2)]), undefined);
});

test('a lone shared query term does not pull unrelated sources into a linked trio', () => {
  const q = '摄影比赛上我领到的凭证对应的礼盒里，原配物品换成了什么？';
  const rows = archive([
    '摄影比赛我领了画着春笋的凭证，小刚领了画着荷花的凭证。',
    '春笋对应山野礼盒，荷花对应池塘礼盒。',
    '山野礼盒的帽子换成了方巾，池塘礼盒的水杯换成了茶壶。',
    '旧货市场交换物品的摊主借了门口的桌子。',
  ]);
  assert.deepEqual(neighbourhood(q, rows), rows.slice(0, 3));
});

const config = { model: 'fixture', url: 'http://127.0.0.1:1' };
for (const [query, lines, rival] of [
  [
    '老提琴放在哪个房间？',
    [
      '我家老提琴是钱老师送我的，手鼓来自伯伯。',
      '钱老师送的乐器取名云杉，伯伯送的叫银杏。',
      '云杉放进了紫色箱子，银杏放进了白色布袋。',
      '紫色箱子搬到了地下室，白色布袋收进了阁楼。',
    ],
    '云杉和银杏后来都借出去了。',
  ],
  [
    '跟奶奶同住的亲戚，家里老二喜欢哪种运动？',
    [
      '奶奶和我姑姑一起住。',
      '姑姑家有两个小孩，老大叫圆圆，老二叫平平。',
      '圆圆爱滑冰，平平爱打球。',
    ],
    '姑姑还在附近有间书屋。',
  ],
  [
    '邮票最后还剩几枚？',
    [
      '寄售处收了四打邮票。',
      '寄售处第一天售出了邮票十二枚。',
      '邮票又卖出三分之一，没卖掉的都留了下来。',
    ],
    '寄售处又收到两张照片。',
  ],
]) {
  test('sparse clues require unambiguous links for ' + query, async () => {
    const rows = archive(lines);
    for (const view of [rows, rows.toReversed()])
      assert.deepEqual(
        (await linkedNeighbours(query, view, config))?.evidence,
        rows.slice(0, lines.length),
      );
    for (const extra of [rival, '撤回，' + lines[1]])
      assert.equal(await linkedNeighbours(query, archive([...lines, extra]), config), undefined);
  });
}

test('parallel team labels must agree in both directions', () => {
  const start = '红队和蓝队出发。';
  assert.ok(sameEvent([start, '蓝队和红队到达。']));
  for (const other of ['绿队和红队到达。', '红队到达。', '蓝队和红队以及绿队到达。'])
    assert.equal(sameEvent([start, other]), false);
});
