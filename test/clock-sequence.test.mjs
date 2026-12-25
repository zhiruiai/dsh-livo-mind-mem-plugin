import assert from 'node:assert/strict';
import test from 'node:test';
import { groupCheck } from '../lib/answer/cross-reading.js';

test('only the elapsed prefix and one full later run consume the continuous interval', () => {
  const q = '昨天晚上风扇停下的时候，净化器还要再运行多少分钟？';
  const a = '昨天晚上净化器连续工作了一小时半。';
  const b = '昨天晚上净化器运行了20分钟后，我才启动风扇。';
  const c = '昨天晚上风扇用的是低速模式，全程半小时。';
  assert.equal(groupCheck(q, [c, a, b]), '90 − 20 − 30 = 40分钟');
  for (const rows of [
    [a, b, c.replace('全程', '第一段')],
    [a, b.replace('风扇', '吊扇'), c],
    [a.replace('连续', '断续'), b, c],
    [a, b, c.replace('昨天', '今天')],
    [a, b.replace('20', '70'), c],
    [a, b, c, c.replace('半小时', '一小时')],
  ])
    assert.equal(groupCheck(q, rows), undefined, rows.join(''));
});

test('individual delays must cover every intervening occurrence exactly once', () => {
  const q = '我星期五上午第四次听到提示铃响时是几点？';
  const a = '周五上午我的第一遍提示铃设在8点一刻。';
  const b = '周五上午提示铃头一次响，我按了延后7分钟。';
  const c = '周五上午第二遍提示铃我又按了延后13分钟。';
  const d = '周五上午提示铃第三次响后，我选了顺延一刻钟。';
  assert.equal(groupCheck(q, [c, d, b, a]), '08:15 + 7分钟 + 13分钟 + 15分钟 = 08:50');
  assert.equal(groupCheck(q.replace('四', '三'), [c, a, b]), '08:15 + 7分钟 + 13分钟 = 08:35');
  assert.equal(groupCheck(q, [c, a, b]), undefined);
  for (const bad of [
    c.replace('二', '三'),
    c.replace('周五', '周六'),
    c.replace('上午', '下午'),
    c.replace('提示铃', '门铃'),
    c.replace('按了', '没有按'),
    c.replace('我又按了', ''),
    c + '已作废。',
    c.replace('13分钟', '五小时'),
    c.replace('13分钟', '1小时65分'),
  ])
    assert.equal(groupCheck(q, [a, b, bad, d]), undefined, bad);
});

test('the first departure and interval belong to the same service, stop and period', () => {
  const q = '周一我在东湖桥等的班车该几点发车？';
  const a = '东湖桥班车周一首班早上6点40分发车。';
  const b = '东湖桥班车周一上午每隔8分钟发一班。';
  const c = '周一我在东湖桥等的是从首班算起的第五趟班车。';
  const other = '东湖乔周一上午的班车每10分钟发一班。';
  for (const rows of [
    [a, b, c],
    [other, b, c, a],
  ]) {
    assert.equal(groupCheck(q, rows), '06:40 + (5 − 1) × 8分钟 = 07:12');
  }
  for (const rows of [
    [a, c, other],
    [a, b, c, other.replace('东湖乔', '东湖桥')],
    [a, b, c, b.replace('8', '7')],
    [a, b.replace('上午', '下午'), c],
    [a, b.replace('班车', '快车'), c],
    [a, b, c.replace('周一', '周日')],
    [a, b, c.replace('从首班算起的', '')],
    [a, b, c.replace('五', '五十')],
  ])
    assert.equal(groupCheck(q, rows), undefined, rows.join(''));
});
