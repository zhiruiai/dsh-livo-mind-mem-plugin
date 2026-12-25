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

test('a clear duration correction replaces only the length of the same class', () => {
  const q = '周二绘画课几点下课？';
  const course = [
    '周二绘画课原定09:10开课。',
    '周二绘画课比原计划推迟半小时开课。',
    '周二绘画课持续一小时。',
  ];
  const end = (...notes) => calculateEvidence(q, rows(...course, ...notes).reverse());
  const proof = end('后来只上了半小时。');
  assert.equal(proof?.answer, '10:10');
  assert.equal(proof.calculation, '09:10 + 30分钟 + 30分钟 = 10:10');
  assert.deepEqual(
    proof.evidence.map((r) => r.value),
    [...course, '后来只上了半小时。'],
  );
  assert.equal(end('那节课实际只上了45分钟。')?.answer, '10:25');
  assert.equal(end('我去买了水。', '周二绘画课的时长改为40分钟。')?.answer, '10:20');
  assert.equal(
    calculateEvidence(q, rows('周二绘画课09:10开课。', course[2], '最终只上了30分钟。'))?.answer,
    '09:40',
  );
  for (const notes of [
    ['周二的舞蹈课也结束了。', '后来只上了半小时。'],
    ['后来只上了半小时。', '这节课不上了。'],
    ['这节课不上了。', '后来只上了半小时。'],
    ['后来只上了半小时。', '实际只上了40分钟。'],
    ['老师说这节课只上45分钟。'],
    ['后来可能只上了半小时。'],
    ['后来只上了半小时，接着补了十分钟。'],
    ['这节课时长改为0分钟。'],
  ])
    assert.equal(end(...notes), undefined, notes.join(''));
  const stale = rows(...course, '后来只上了半小时。');
  stale[3].at += 86400000;
  assert.equal(calculateEvidence(q, stale), undefined);
  stale[3].at = stale[2].at;
  assert.equal(calculateEvidence(q, stale), undefined);
});

test('an unnamed correction invalidates the previous end time, even without the event name', () => {
  const course = [
    '周二绘画课原定09:10开课。',
    '周二绘画课比原计划推迟半小时开课。',
    '周二绘画课持续一小时。',
  ];
  const end = (note) => calculateEvidence('周二绘画课几点下课？', rows(...course, note));
  assert.equal(end('明天我要买三瓶水。')?.answer, '10:40');
  for (const note of [
    '后来只上了一会儿。',
    '那节课其实11:30才下课。',
    '这节课不上了。',
    '老师说这节课只上45分钟。',
    '原定的时间不变。',
    '按原计划上课。',
    '下课时间是十一点。',
  ])
    assert.equal(end(note), undefined, note);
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
