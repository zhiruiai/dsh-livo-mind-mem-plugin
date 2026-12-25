import assert from 'node:assert/strict';
import test from 'node:test';
import { groupCheck } from '../lib/answer/cross-reading.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';

test('offsets compose in either direction, independent of source order and labels', () => {
  for (const [unit, item] of [
    ['台', '投影仪'],
    ['张', '海报'],
    ['个', '零件'],
  ]) {
    for (const delta of [-13, -2, 1, 8])
      for (const second of [-9, 5, 12]) {
        const describe = (n) => (n > 0 ? '多' : '少') + Math.abs(n) + unit + item + '。';
        const a = '东库有29' + unit + item + '。',
          b = '西库比东库' + describe(delta),
          c = '西库比南库' + describe(second);
        const q = '南库有多少' + unit + item + '？';
        for (const rows of [
          [a, b, c],
          [c, a, b],
          [b, c, a],
        ]) {
          const proof = groupCheck(q, rows);
          assert.equal(proof?.split(' = ')[1], 29 + delta - second + unit);
        }
      }
  }
});

test('different dimensions, dangling names, branches, uncertain amounts and negative inventory have no proof', () => {
  const q = '青柜有多少件样品？',
    a = '蓝柜有17件样品。',
    b = '蓝柜比白柜多9件样品。',
    c = '青柜比白柜少3件样品。';
  assert.equal(groupCheck(q, [a, b, c]), '17 − 9 − 3 = 5件');
  for (const rows of [
    [a, b, c.replace('件', '箱')],
    [a, b, c.replace('样品', '衣服')],
    [a, b, c.replace('3', '13')],
    [a, b, c.replace('白柜', '灰柜')],
    [a, b, c.replace('3', '大约3')],
    [a, b, c, b.replace('9', '7')],
    [a, b, c, '青柜比蓝柜多4件样品。'],
    [a, b, c, '白柜比绿柜多1件样品。'],
    [a, b, c, '说明已撤回。'],
  ])
    assert.equal(groupCheck(q, rows), undefined, JSON.stringify(rows));
});

test('the indicated clock is a named endpoint; ambiguous readings and clock rollover abstain', () => {
  const q = '墙钟是几点几分？',
    a = '手表显示14:18。',
    b = '手表比手机快六分钟。',
    c = '墙钟比手机慢12分钟。';
  assert.equal(groupCheck(q, [a, c, b]), '14:18 − 6分钟 − 12分钟 = 14:00');
  assert.equal(groupCheck(q, [a, b, c, '手表显示14:21。']), undefined);
  assert.equal(groupCheck(q, [a.replace('14:18', '00:10'), b, c]), undefined);
  assert.equal(groupCheck('其他墙钟是几点？', [a, b, c]), undefined);
  assert.equal(groupCheck(q, [a, b, c.replace('慢', '可能慢')]), undefined);
  assert.equal(groupCheck(q, [a, b, c.replace('手机', '闹钟')]), undefined);
  const red = '红灯亮起时，' + a,
    green = '绿灯熄灭时，手表显示14:21。';
  assert.equal(groupCheck(q, [b, red, c, green]), undefined);
  assert.equal(
    groupCheck('绿灯熄灭时，' + q, [b, red, c, green]),
    '14:21 − 6分钟 − 12分钟 = 14:03',
  );
});

test('a proof is conditional, appears once and never survives a missing or clipped operand', () => {
  const rows = ['书架有39本画册。', '小柜比书架少8本画册。', '壁柜比小柜多5本画册。'];
  const show = (excerpt, budget) =>
    renderMemoryContext(
      {
        selectedSources: true,
        tentative: true,
        evidence: rows.map((quote, i) => ({
          id: 'r' + i,
          quote,
          at: i + 1,
          sourceForm: excerpt === i ? 'excerpt' : 'whole',
        })),
      },
      '壁柜有多少本画册？',
      budget,
    );
  const full = show();
  assert.match(full, /39 − 8 \+ 5 = 36本.*若属于同一事项就直接回答36本/u);
  assert.equal(full.split(' = ').length, 2);
  for (const s of rows) assert.equal(full.split(s).length, 2);
  for (const i of [0, 1, 2]) assert(!show(i).includes('36本'));
  const shorter = show(undefined, [...full].length - 1);
  assert(!shorter.includes('36本'));
  for (const s of rows) assert(shorter.includes(JSON.stringify(s)));
});
