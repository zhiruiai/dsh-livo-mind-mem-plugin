import test from 'node:test';
import assert from 'node:assert/strict';
import { anchoredEvent } from '../lib/retrieval/evidence-pair.js';
import { combinedRate } from '../lib/answer/quantity-bridge.js';

test('independent event terms must agree across the whole visible archive', () => {
  const q = '给阳台铺地板，木板和安装费总共多少元？';
  const rows = [
    '我给阳台地板买了6块木板。',
    '阳台地板木板每块30元。',
    '阳台地板安装费每块8元。',
    '客厅地板瓷砖每块40元。',
  ];
  assert.deepEqual(anchoredEvent(q, rows, [0, 1, 2, 3]), [0, 1, 2]);
  assert.deepEqual(anchoredEvent(q, rows, [3, 2, 0, 1]), [2, 0, 1]);
  const rivals = [...rows.slice(0, 3), '客厅地板木板每块40元。'];
  assert.equal(anchoredEvent(q, rivals, [0, 1, 2, 3]), undefined);
  assert.equal(anchoredEvent(q, [...rows, '地板还有优惠。'], [0, 1, 2, 3]), undefined);
  assert.equal(anchoredEvent(q, [...rows, '阳台地板安装费改成每块7元。'], [0, 1, 2, 3]), undefined);
  assert.equal(
    anchoredEvent('电影院几点开门？', ['电影院上午', '电影院下午', '电影院明天'], [0, 1, 2]),
    undefined,
  );
  const [a, b, c] = rows;
  assert.equal(combinedRate(q, [b, a, c]), '6 × (30 + 8) = 228元');
  for (const bad of [
    '每件8元。',
    '每块8元另收服务费。',
    '每块约8元。',
    '不收费。',
    '每块8元到12元。',
  ])
    assert.equal(combinedRate(q, [a, b, '阳台地板安装费' + bad]), undefined);
  assert.equal(combinedRate(q, [a, b + '含安装费。', c]), undefined);
  assert.equal(combinedRate(q, [a, b, c, rows[3]]), undefined);
  assert.equal(combinedRate(q.replace('和安装费', '的安装费'), [a, b, c]), undefined);
  assert.equal(
    combinedRate(q.replace('和安装费', '的加工费'), [a, b, c.replace('安装费', '加工费')]),
    undefined,
  );
  assert.equal(anchoredEvent(q, [a, b, c, '木板安装费改成每块7元。'], [0, 1, 2, 3]), undefined);
});
test('two-ingredient totals need the measured ingredient in the correct position and matching dimensions', () => {
  const q = '亲子课的面团总共多少克？';
  const a = '亲子课我做了4份面团。',
    b = '亲子课面团每份用90克面粉。',
    c = '亲子课面团只用面粉和水，质量比是三比二。';
  assert.equal(combinedRate(q, [a, c, b]), '4 × 90 × (3 + 2) ÷ 3 = 600克');
  for (const bad of ['体积比是三比二', '质量比是零比二', '质量比是七比三', '大约是三比二'])
    assert.equal(combinedRate(q, [a, b, c.replace('质量比是三比二', bad)]), undefined);
  assert.equal(combinedRate(q, [a, b, c.replace('面粉和水', '水和面粉')]), undefined);
  assert.equal(combinedRate('亲子课做面团，面粉总共多少克？', [a, b, c]), undefined);
  assert.equal(combinedRate('亲子课的面团用的水总共多少克？', [a, b, c]), undefined);
  assert.equal(combinedRate(q, [a.replace('4份', '4瓶'), b, c]), undefined);
  assert.equal(combinedRate(q, [a.replace('面团', '面团('), b, c]), undefined);
});
