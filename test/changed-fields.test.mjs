import assert from 'node:assert/strict';
import test from 'node:test';
import { changedField } from '../lib/language/changed-fields.js';

const history = (...sources) => sources.map((value, at) => ({ at, value, id: at + 1 }));
function check(q, rows, answer, ...evidence) {
  const result = changedField(q, rows);
  assert.equal(result?.answer, answer, q);
  assert.deepEqual(result.evidence, evidence);
  assert.ok(evidence[0].value.includes(answer));
  assert.ok(result.anchors.length && result.anchors.length <= 2);
  for (const anchor of result.anchors) {
    assert.ok(anchor && anchor.length <= 20 && evidence[0].value.includes(anchor));
  }
  assert.deepEqual(changedField(q, rows.toReversed()), result);
}

test('an event handover binds only the adjacent task and the successor', () => {
  const q = '义卖会现在谁负责摊位登记？';
  const rows = history(
    '义卖会上，任和负责摊位登记。',
    '义卖会的分工刚调整过，范晓接手了摊位登记，陈羽接手了现场摄影。',
    '交流会的分工刚调整过，梅凡接手了摊位登记。',
    q,
  );
  check(q, rows, '范晓', rows[1]);
  check('义卖会的摊位登记由谁负责？', rows, '范晓', rows[1]);
  const direct = history('谢琴接替沈南负责义卖会的摊位登记。');
  check('现在谁负责义卖会的摊位登记？', direct, '谢琴', direct[0]);
  for (const source of [
    '我们谈到义卖会，范晓接手了摊位登记。',
    '义卖会的排班调整了，交流会上，范晓接手了摊位登记。',
    '义卖会上，范晓接手了摊位登记表。',
    '义卖会的摊位登记由范晓和陈羽接手。',
    '秋季义卖会的摊位登记由范晓接手。',
    '范晓帮忙接手了义卖会的摊位登记。',
  ])
    assert.equal(changedField(q, history(source))?.answer, undefined, source);
});

test('current and original room need separate literal evidence for the same event', () => {
  const q = '读剧会现在在哪间会议室开？';
  const rows = history(
    '读剧会原定在三号会议室。',
    '读剧会改到了西楼302会议室。',
    '排练会改到四号会议室。',
  );
  check(q, rows, '西楼302会议室', rows[1]);
  check('读剧会原来在哪里举行？', rows, '三号会议室', rows[0], rows[1]);
  assert.equal(changedField('读剧会原来在哪里举行？', rows.slice(1)), 'conflict');
  for (const source of [
    '读剧会改到了周四。',
    '弟弟的读剧会改到南楼101室。',
    '读剧会的彩排改到北楼203室。',
  ]) {
    assert.equal(changedField(q, history(source))?.answer, undefined, source);
  }
});

test('monthly payment date keeps its bill, recurrence and literal day', () => {
  const q = '我现在每月几号交网费？';
  const rows = history('我每月8号交网费。', '网费改成每月二十三号交。', '水费改成每月5号交。');
  check(q, rows, '二十三号', rows[1]);
  check('网费原来每月几号交？', rows, '8号', rows[0], rows[1]);
  const debit = history('我的车贷扣款日改成了每月16日。');
  check('我的车贷扣款日现在是每月几号？', debit, '16日', debit[0]);
  for (const source of [
    '妹妹改成每月6号交网费。',
    '网费改成这个月12号交。',
    '网费改成每月32号交。',
    '网费照旧，改成每月7号交电费。',
  ])
    assert.equal(changedField(q, history(source))?.answer, undefined, source);
});

test('internal extensions preserve the named owner and never extract a contact number', () => {
  const q = '仓储部的分机号现在是多少？';
  const rows = history('仓储部的分机号是312。', '仓储部分机已改为0412。');
  check(q, rows, '0412', rows[1]);
  const own = history('行政给我重新分配了分机603。', '前台的分机改为308。');
  check('我的分机号现在是多少？', own, '603', own[0]);
  const transfer = history('仓储部的分机从603改成了308。');
  check(q, transfer, '308', transfer[0]);
  for (const source of [
    '仓储部主管的分机改成615。',
    '仓储部的分机改为13912345678。',
    '仓储部的分机已改为615，联系电话已登记。',
  ])
    assert.equal(changedField(q, history(source))?.answer, undefined, source);
});

test('a competing statement or withdrawal needs a strictly newer explicit change', () => {
  const q = '巡演彩排现在在哪里举行？';
  const change = '巡演彩排改到南厅。';
  const later = '巡演彩排改到北厅。';
  for (const source of ['巡演彩排取消了。', '巡演彩排在西厅。', '巡演彩排地点待定。现在在哪？']) {
    const rows = history(change, source, later);
    assert.equal(changedField(q, rows.slice(0, 2)), 'conflict', source);
    check(q, rows, '北厅', rows[2]);
  }
  const ties = history(change, later);
  ties[1].at = ties[0].at;
  assert.equal(changedField(q, ties), 'conflict');
  assert.equal(changedField(q, history(change + '后来又改到西厅。')), 'conflict');
  for (const source of [
    '有人说，' + change,
    '假如合适，' + change,
    '从下个月起，' + change,
    '请把这件事保密。' + change,
    change + '请转发给大家。',
    change + '门禁码是0837。',
    '巡演彩排改到南厅了吗？',
  ])
    assert.equal(changedField(q, history(source))?.answer, undefined, source);
});
