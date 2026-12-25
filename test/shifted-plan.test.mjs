import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateEvidence } from '../lib/language/derived-answer.js';

const q = '我周日晚上的合唱排练是几点结束的？';
const span = '周日晚合唱排练从开始到结束一共90分钟。';
const base = '我周日晚那场合唱排练原定晚上7点40分开始。';
const earlier = '我周日晚那场合唱排练比原定时间提前了20分钟开始。';
const rows = (...lines) => lines.map((value, at) => ({ value, at }));
const read = (...lines) => calculateEvidence(q, rows(...lines));

test('a single shift and duration require all three sources', () => {
  const proof = read(span, base, earlier);
  assert.equal(proof.answer, '20:50');
  assert.equal(proof.calculation, '19:40 − 20分钟 + 90分钟 = 20:50');
  assert.equal(proof.includeSince, 0);
  assert.equal(proof.sameWeek, true);
  assert.equal(calculateEvidence(q, proof.evidence.slice(1)), undefined);
  const course = rows(
    '周二绘画课原定09:10开课。',
    '周二绘画课比原计划推迟半小时开课。',
    '周二绘画课持续一小时。',
  );
  assert.equal(calculateEvidence('周二绘画课几点下课？', course.reverse())?.answer, '10:40');
});

test('ambiguous, withdrawn, unrelated and overnight shifts are unsafe', () => {
  for (const lines of [
    [span, base, earlier, earlier.replace('20', '30')],
    [span, base, earlier.replace('合唱排练', '乐队排练')],
    [span, base, earlier, '这次活动取消了。'],
    [span, base, earlier, '最后是11:20下课。'],
    [span, base, earlier, '最终只上了30分钟。'],
    [span, base, earlier, '上面那条不对。'],
    [span, '刚才的记录撤销。', base, earlier],
    [span.replace('周日', '周六'), base, earlier],
    [span, base.replace('晚上', ''), earlier],
    [span, base.replace('晚上7点40分', '23:25'), earlier],
    [span, base, earlier.replace('提前', '可能提前')],
  ])
    assert.equal(read(...lines), undefined, lines.join(''));
});
