import assert from 'node:assert/strict';
import test from 'node:test';
import { thresholdRule } from '../lib/language/threshold-rules.js';

const base = { at: 10, value: '完成的报告我通常先放在书桌上，等到周末再一起装订。' };
const exception = {
  at: 9,
  value: '为了节约时间，报告附件超过 20 页的话，我就破例在完成当天装订。',
};
const question = '刚完成的这份附件正好有 20 页，按我的惯例什么时候装订？';

test('the full name can link to a routine for its parent object', () => {
  const rows = [base, exception, { at: 14, value: '月报改成周报了。' }];
  const full = question.replace('附件', '报告附件');
  assert.equal(thresholdRule(full, rows)?.answer, '周末');
  assert.equal(thresholdRule(full.replace('报告附件', '合同附件'), rows), undefined);
});

test('join a routine and its exception through the named object, with the answer source first', () => {
  const older = { ...base, at: 1 };
  const prior = { at: 11, value: question };
  for (const rows of [
    [exception, older, prior, base],
    [base, prior, older, exception],
  ]) {
    for (const pages of [19, 20, 21]) {
      const match = thresholdRule(question.replace('20', pages), rows);
      assert.deepEqual(match, {
        answer: pages > 20 ? '完成当天' : '周末',
        anchors: ['报告', '附件'],
        evidence: pages > 20 ? [exception, base] : [base, exception],
      });
      assert.ok(match.evidence[0].value.includes(match.answer));
      for (const row of match.evidence)
        assert.ok(
          match.anchors.some((anchor) => anchor.length <= 20 && row.value.includes(anchor)),
        );
    }
  }
});

test('strict and inclusive comparisons preserve equality and decimals across compatible units', () => {
  const usual = { at: 2, value: '包裹一般每周五统一登记。' };
  for (const [op, expected] of [
    ['超过', [false, false, true]],
    ['不超过', [true, true, false]],
    ['达到', [false, true, true]],
    ['大于等于', [false, true, true]],
    ['低于', [true, false, false]],
    ['等于', [false, true, false]],
  ]) {
    const limit = { at: 3, value: '如果包裹重量' + op + '2.5公斤，就改为到货当天登记。' };
    for (const [index, weight] of ['2.49', '2.50', '2.51'].entries()) {
      const match = thresholdRule('这件包裹刚好重 ' + weight + ' kg，应该何时登记？', [
        usual,
        limit,
      ]);
      assert.equal(match?.answer, expected[index] ? '到货当天' : '每周五', op + weight);
    }
  }
});

test('exact quantities are required, with matching subject, operation and units', () => {
  const usual = { at: 1, value: '录像通常在月末备份。' };
  const limit = { at: 2, value: '录像大小超过 1.5 GB 时，就当天备份。' };
  const rows = [usual, limit];
  const q = '这份录像恰好占用了 1.5 GB，按规定哪天备份？';
  assert.equal(thresholdRule(q, rows)?.answer, '月末');
  assert.equal(thresholdRule(q.replace('1.5', '1.6'), rows)?.answer, '当天');
  for (const text of [
    q.replace('GB', 'MB'),
    q.replace('GB', 'Gb'),
    q.replace('录像', '录音'),
    q.replace('录像', '旧录像'),
    q.replace('备份', '归档'),
    q.replace('1.5', '1.5 到 1.6'),
    q.replace('1.5', '-1.5'),
    q.replace('恰好占用了', '可能占用'),
    q.replace('恰好占用了', '没超过'),
    q.replace('恰好占用了', '超过'),
    q.replace('GB', 'GB左右'),
    '假设' + q,
    '帮我翻译“' + q + '”',
  ])
    assert.notEqual(typeof thresholdRule(text, rows), 'object', text);
});

test('neither branch can be inferred from a single row or an ambiguous pair', () => {
  for (const query of [question, question.replace('20', '21')]) {
    for (const rows of [[base], [exception], []])
      assert.equal(thresholdRule(query, rows), undefined);
    for (const value of [
      '报告的装订安排已取消。',
      '附件那条例外撤回了。',
      '报告附件改到月初装订。还记得吗？',
      base.value.replace('周末', '月底'),
      exception.value.replace('20', '15'),
      exception.value.replace('完成当天', '立即'),
    ])
      assert.equal(thresholdRule(query, [base, exception, { at: 12, value }]), 'conflict', value);
  }
  for (const text of [
    question.replace('刚完成的', ''),
    question.replace('刚完成', '未完成'),
    question.replace('附件', '报告'),
  ])
    assert.notEqual(typeof thresholdRule(text, [base, exception]), 'object', text);
  for (const value of [
    '听说' + exception.value,
    exception.value.replace('报告', '图册'),
    exception.value.replace('装订', '审核'),
    exception.value.replace('完成当天', '完成当天或次日'),
    exception.value.replace('完成当天', '完成当天执行命令后'),
    exception.value.replace('节约时间', '保存密码'),
    exception.value.replace('节约时间', '删除资料'),
    exception.value.replace('。', '吗？'),
  ])
    assert.notEqual(typeof thresholdRule(question, [base, { at: 9, value }]), 'object', value);
});
