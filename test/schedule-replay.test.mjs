import test from 'node:test';
import assert from 'node:assert/strict';
import { scheduleHint } from '../lib/language/schedule-replay.js';
import { sameEvent } from '../lib/retrieval/evidence-pair.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';

const question = '样本复查最后定在几月几日几点？';
const original = '样本复查定在二〇二四年二月二十八日晚上九点。';
const later = '样本复查推迟五个小时。';
const earlier = '样本复查又往前挪了三十分钟。';

test('date math is independent of the machine clock and declines year-dependent answers', () => {
  const hint = (s) => scheduleHint(question, [s, later, earlier]);
  assert.match(hint(original), /=2024年2月29日01:30/u);
  assert.match(hint(original.replace('二〇二四年', '2025年')), /=2025年3月1日01:30/u);
  assert.match(hint('样本复查定在2025年12月31日21:40。'), /=2026年1月1日02:10/u);
  assert.equal(hint(original.replace('二〇二四年', '')), undefined);
  assert.equal(hint('样本复查在四月三十一日晚上九点。'), undefined);
  assert.equal(hint('样本复查在五月一日九点。'), undefined);
  assert.equal(hint('样本复查在六月一日上午八点或九点。'), undefined);
});

test('negative midnight rollover, travel and lead time are separate operations', () => {
  const notes = ['航班原定周一凌晨一点起飞。', '航班提前两个小时。', '航班又推迟一刻钟。'];
  assert.match(scheduleHint('航班周几几点起飞？', notes), /=周日23:15/u);
  assert.equal(scheduleHint('航班周几几点抵达？', notes), undefined);
  assert.match(
    scheduleHint('快船几月几日几点到达？', [
      '快船原定九月三十日晚九点半出发。',
      '快船推迟了九十分钟。',
      '快船又提前半小时，路上要开两个小时。',
    ]),
    /=10月1日00:30/u,
  );
  assert.match(
    scheduleHint('夜跑周几几点开始热身？', [
      '夜跑原定周三晚上八点，跑前热身在开跑前三十分钟开始。',
      '夜跑推后一天。',
      '夜跑再提前十分钟，间隔不变。',
    ]),
    /=周四19:20/u,
  );
});

test('no calculation on resets, ambiguity, parallel events or incomplete duration units', () => {
  for (const alternate of [
    '样本复查改为下午两点。',
    '样本复查取消了。',
    '样本复查没推迟三天。',
    '样本复查顺延两天半。',
    '样本复查比原计划早两天。',
    '样本复查提前三天又推迟一天。',
    '样本复查可能提前十八分钟。',
    '样本复查也许推迟半小时。',
    '据说样本复查应该提前一小时。',
    '隔壁联欢会推迟了一天。',
    '样本复查推迟了三十分钟左右。',
  ]) {
    assert.equal(scheduleHint(question, [original, later, alternate]), undefined, alternate);
  }
  assert.equal(scheduleHint(question, [original, later, earlier, '又推迟了十五分钟。']), undefined);
  assert.equal(scheduleHint(question, [original, later, earlier, earlier]), undefined);
  const context = scheduleHint(question, [original, later, '球赛推迟了一天。', earlier]);
  assert.match(context, /第1、2、4条.*=2024年2月29日01:30/u);
});

test('counts of groups do not replace actual labels and conflicting groups stay separate', () => {
  assert.ok(sameEvent(['花苗分为三组，育苗组要在周二复核。', '育苗组复核时间推迟一天。']));
  assert.equal(sameEvent(['花苗分为三组，育苗组在周二复核。', '对照组复核时间推迟一天。']), false);
  assert.equal(sameEvent(['甲组取样。', '乙组延后取样。']), false);
});

test('ranked schedules keep every quotation, reorder only with distinct times and no excerpts', () => {
  const data = {
    tentative: true,
    selectedSources: true,
    action: 'consider historical evidence',
    sourceOrder: 'relevance',
    evidence: [
      { quote: earlier, id: 'r3', at: 33 },
      { quote: original, id: 'r1', at: 11 },
      { quote: later, id: 'r2', at: 22 },
    ],
  };
  const read = () => renderMemoryContext(data, question);
  const result = read();
  assert.ok(
    result.includes(original) &&
      result.indexOf(original) < result.indexOf(later) &&
      result.indexOf(later) < result.indexOf(earlier),
  );
  assert.doesNotMatch(result, /试算/u);
  assert.equal(renderMemoryContext(data, question, 24), '');
  data.evidence[0].at = 11;
  assert.doesNotMatch(read(), /仅按同一事项/u);
  data.evidence[0].at = 33;
  data.evidence[0].sourceForm = 'excerpt';
  assert.doesNotMatch(read(), /仅按同一事项/u);
});
