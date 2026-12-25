import assert from 'node:assert/strict';
import test from 'node:test';
import { asksBusinessDay, businessDay } from '../lib/language/business-day.js';

const rows = (lines) => lines.map((value, at) => ({ value, at }));
const answer = (q, ...lines) => businessDay(q, rows(lines))?.answer;
const q = '我几月几号可以去松桥修理铺取件？';
const start = '我在2026年1月30日到松桥修理铺送修。';
const closed = '松桥修理铺每周六和周日休息。';
const rule = '送修当天不算，第4个开工日可以取件。';

test('the pickup date uses all three original records in chronological order', () => {
  const evidence = rows([start, closed, rule]);
  const proof = businessDay(q, evidence.toReversed());
  assert.equal(proof.answer, '2月5日');
  assert.deepEqual(proof.evidence, evidence);
  assert.equal(proof.includeSince, 0);
  assert.match(proof.calculation, /不含送修当天.*跳过周六和周日.*第4个开工日.*2026年2月5日/u);
  assert.equal(answer(q, start, closed, rule.replace('不算', '算第一天')), '2月4日');
  assert.equal(answer(q, start, closed, rule.replace('4', '十')), '2月13日');
  assert.equal(asksBusinessDay(q, [start]), true);
  assert.equal(asksBusinessDay(q, [q.replace('几月几号', '2月5日').replace('？', '。')]), false);
  assert.equal(asksBusinessDay('松桥修理铺几月几号开业？'), false);
});

test('a weekly closure skips exactly that weekday, even across a year boundary', () => {
  const ask = '青禾书店的第二个营业日是几月几号？';
  const off = '青禾书店每星期五休息。';
  const count = '青禾书店开业当天不计入营业日。';
  assert.equal(answer(ask, off, count, '青禾书店于4月30日（周四）开业。'), '5月3日');
  assert.equal(answer(ask, off, count, '青禾书店于二〇二六年十二月三十一日开业。'), '1月3日');
  assert.equal(answer(ask, off, count, '青禾书店于2026年12月31日（周三）开业。'), undefined);
  assert.equal(answer(ask, off, count, '青禾书店于4月30日开业。'), undefined);
});

test('only the unnamed rule needs adjacent evidence and other workshops do not veto it', () => {
  const other = '北河工坊于2026年2月1日开工。';
  const topic = '我在图书馆借了两本书。';
  const named = '松桥修理铺' + rule;
  assert.equal(answer(q, start, other, closed, topic, named, topic), '2月5日');
  assert.equal(answer(q, other, start, closed, rule, topic), '2月5日');
  assert.equal(answer(q, start, other, closed, rule, topic), undefined);
  assert.equal(answer(q, start, closed, topic, rule), undefined);
  const evidence = rows([start, closed, named]);
  assert.equal(businessDay(q, [...evidence, { at: 1, value: topic }]), undefined);
  for (const extra of ['刚才那条不算。', '上面那条无效。', '周四也休息。', '节假日除外。']) {
    assert.equal(answer(q, start, topic, closed, named, extra), undefined);
  }
});

test('an explicit first workday must be open and resolve the leap day', () => {
  const ask = '松桥工坊的第三个开工日是几月几日？';
  const off = '松桥工坊周末休息。';
  const count = '松桥工坊开工当天算第一个开工日。';
  const compute = (date) => answer(ask, '松桥工坊于' + date + '开工。', off, count);
  assert.equal(compute('2024年2月27日'), '2月29日');
  assert.equal(compute('2026年1月30日'), '2月3日');
  assert.equal(compute('2026年1月31日'), undefined);
  assert.equal(compute('2月27日（周二）'), undefined);
  assert.equal(compute('2025年2月29日'), undefined);
  assert.equal(compute('2024年4月31日'), undefined);
});

test('missing, ambiguous, exceptional or superseded schedules cannot prove a date', () => {
  for (const lines of [
    [closed, rule],
    [start, rule],
    [start, closed],
    [start, closed.replace('松桥', '松桥南'), rule],
    [start, closed, '松桥南修理铺' + rule],
    [start, closed.replace('休息', '休息，节假日除外'), rule],
    [start, closed.replace('每周六和周日', '周五'), rule],
    [start, closed, rule.replace('送修当天不算，', '')],
    [start, closed, rule.replace('送修', '开工')],
    [start, closed, rule.replace('可以取件', '可以开工')],
    [start, closed, rule.replace('4', '三四')],
    [start, closed, rule.replace('4', '0')],
    [start, closed, '如果' + rule],
    [start, closed, rule, '刚才记错了。'],
    [start, closed, '节假日也休息。', rule],
    ['松桥修理铺每周三休息。', start, closed, rule],
    [start, closed, start.replace('松桥', '枫林'), rule],
  ])
    assert.equal(answer(q, ...lines), undefined, lines.join(' / '));
  assert.equal(
    businessDay(
      q,
      rows([start, closed, rule]).map((r) => ({ ...r, at: 1 })),
    ),
    undefined,
  );
});
