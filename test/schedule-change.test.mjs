import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateEvidence, requiresPlan } from '../lib/language/derived-answer.js';

const history = (...lines) => lines.map((value, i) => ({ value, at: 100 + i }));

test('replay absolute and incremental edits in time order, retaining superseded sources', () => {
  const rows = history(
    '周三的木工课原定下午两点开始。',
    '周四的排练推迟十分钟。',
    '周三木工课改到15:40开始。',
    '周三木工课比新时间提前一刻钟开始。',
    '周三木工课又推迟十分钟。',
    '周三木工课持续一个半小时。',
  );
  const q = '周三木工课最终几点结束？';
  const result = calculateEvidence(q, rows.toReversed());
  assert.equal(result.answer, '17:05');
  assert.equal(result.calculation, '15:40 − 15分钟 + 10分钟 + 90分钟 = 17:05');
  assert.deepEqual(result.evidence, [rows[0], ...rows.slice(2)]);
  assert.equal(result.includeSince, rows[0].at);
  assert.deepEqual(result.anchors, ['木工课']);
  assert.equal(result.sameWeek, true);
  assert.deepEqual(calculateEvidence(q, result.evidence), result);
  rows.push({ at: 106, value: '周三木工课最终改为比原计划晚半小时开始。' });
  assert.equal(calculateEvidence('周三木工课现在几点开始？', rows).answer, '14:30');
  assert.equal(calculateEvidence('周三木工课原定几点开始？', rows), undefined);
});

test('a delayed arrival implies departure only with explicit handoffs at the same site', () => {
  const q = '小货车几点从沙塘码头出发？请注明是当天还是次日，用24小时制。';
  const rows = history(
    '到沙塘码头的小货车原定23:15到场，到场立即装车，装完就出发。',
    '沙塘码头的小货车到场时间延后了半小时。',
    '沙塘码头的小货车装车需要20分钟。',
  );
  assert.ok(requiresPlan(q));
  assert.equal(calculateEvidence(q, rows).answer, '次日00:05');
  assert.equal(calculateEvidence(q, rows.slice(0, 2)), undefined);
  rows[0].value = rows[0].value.replace('23:15', '22:15');
  assert.equal(calculateEvidence(q, rows).answer, '当天23:05');
  rows[0].value = '到沙塘码头的小货车原定23:15到场。';
  assert.equal(calculateEvidence(q, rows), undefined);
});

test('use the revised interval only when both stages are consecutive', () => {
  const q = '校庆音乐会调整后，下半场几点开始？请用24小时制回答。';
  const rows = history(
    '校庆音乐会原定下午三点半开场，上半场持续40分钟，接着进入中场休息，中场休息结束后下半场立即开始。',
    '校庆音乐会提前十五分钟开场，中场休息由10分钟延长到25分钟。',
  );
  assert.equal(calculateEvidence(q, rows).answer, '16:20');
  rows[1].value = rows[1].value.replace('延长到', '缩到');
  assert.equal(calculateEvidence(q, rows), undefined);
});

test('reject competing clocks, withdrawals, missing baselines, and ambiguous revisions', () => {
  const q = '讲座现在几点结束？';
  const rows = history('讲座原定17:00结束。', '讲座结束时间提前了十分钟。');
  assert.equal(calculateEvidence(q, rows).answer, '16:50');
  assert.equal(calculateEvidence(q, rows.slice(1)), undefined);
  for (const value of [
    '讲座17:20结束。',
    '讲座可能再推迟半小时。',
    '刚才那条作废。',
    '这场取消了。',
    '讲座推迟二十分钟。',
    '上面的调整撤回。',
    '之前那条不算。',
    '讲座不再提前了。',
    '讲座开始时间再推迟半小时。',
    '周四讲座又延后十分钟。',
  ])
    assert.equal(calculateEvidence(q, [...rows, { value, at: 103 }]), undefined, value);
  rows[1].at = rows[0].at;
  assert.equal(calculateEvidence(q, rows), undefined);
});
