import test from 'node:test';
import assert from 'node:assert/strict';
import { scheduleHint } from '../lib/language/schedule-replay.js';
import { delayReport, sameEvent, statement } from '../lib/retrieval/evidence-pair.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';
import { calculateEvidence } from '../lib/language/derived-answer.js';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';
import { responseContext } from '../lib/harness/recall-context.js';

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

test('a normal leg and explicit stop cross midnight once, without inventing return time', () => {
  const q = '接驳车实际到达营地是星期几几点？';
  const a = '接驳车在星期日晚上十一点从车站出发。';
  const b = '接驳车从车站到营地按正常车速要开两小时。';
  const c = '去营地的途中接驳车停了四十分钟，其余时间都按正常车速走。';
  const evidence = [a, b, c].map((quote, at) => ({ quote, at, id: String(at) }));
  const view = renderMemoryContext(
    { tentative: true, selectedSources: true, action: 'consider historical evidence', evidence },
    q,
  );
  assert.match(view, /=周一01:40/u);
  assert.ok([a, b, c].every((s) => view.includes(s)));
  for (const note of [
    c.replace('接驳车', '大巴车'),
    c.replace('正常', '较慢'),
    c.replace('停了', '没停了'),
  ])
    assert.equal(scheduleHint(q, [a, b, note]), undefined);
  assert.equal(scheduleHint(q.replace('营地', '车站'), [a, b, c]), undefined);
});

test('shortening a named process changes its completion, not the start', () => {
  const q = '我几点取出面团？';
  const a = '面团放进醒发箱时是周五晚上十点半。';
  const b = '面团在醒发箱里要待三个半小时。';
  const c = '面团的醒发时间缩短了十分钟，到点就取出来了。';
  assert.match(scheduleHint(q, [a, b, c]), /=周六01:50/u);
  for (const note of [
    c.replace('面团', '面包'),
    c.replace('醒发', '烤制'),
    c.replace('缩短了', '缩短到'),
    c.replace('十分钟', '四个小时'),
  ])
    assert.equal(scheduleHint(q, [a, b, note]), undefined);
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
  assert.ok(sameEvent(['我坐那班客轮。', '公告说那班客轮改期了。']));
  assert.equal(sameEvent(['甲班改期了。', '乙班照旧。']), false);
});

test('a navigation report is usable for timing only and never authorizes a reminder', () => {
  const report = '地图提醒我山路封闭，车程增加十分钟。';
  assert.ok(delayReport(report));
  assert.equal(statement(report), false);
  for (const s of [
    '提醒我明天检查路况，车程还有十分钟。',
    '导航提醒我请你发给大家，车程增加十分钟。',
    '地图提醒我路口封闭，你提醒我车程多留十分钟。',
    '导航提醒我别忘了密码，车程增加十分钟。',
  ])
    assert.equal(delayReport(s), false, s);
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

test('an exact named schedule survives reordering and is checked again before delivery', async (t) => {
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  const scope = { role: 'desk', subject: 'me', speaker: 'me', audience: ['me'] };
  const add = (at, text, extra = {}) =>
    db.write({ ...scope, id: 'evt-' + at, at, text, captureEpisodes: 'conversation', ...extra });
  const q = '研讨会最后定在几月几日几点开始？';
  const read = { ...scope, at: 100, text: q };
  add(1, '研讨会原定2024年12月31日晚上十点开始。');
  add(3, '研讨会又提前五十分钟。');
  add(2, '研讨会推迟三个小时。');
  const { result } = await selectMemory({
    engine: db,
    read,
    mind: true,
    reasoner: false,
    privateArchive: true,
  });
  assert.equal(result.reason, 'linked_recall');
  const verify = () => verifyLinkedAnswer(db, read, result.evidence, 'question');
  assert.equal(verify(), '2025年1月1日00:10');
  const context = responseContext(result, null, new Set(), [], q);
  context.verifiedLink = { question: q, answer: verify() };
  const view = renderMemoryContext(context, q);
  assert.ok(result.evidence.every((r) => view.includes(r.text)));
  assert.ok(view.includes(verify()));
  assert.equal(verifyLinkedAnswer(db, read, result.evidence.slice(1), 'question'), null);
  assert.equal(
    verifyLinkedAnswer(db, { ...read, audience: ['me', 'visitor'] }, result.evidence, 'question'),
    null,
  );
  add(4, '那条已经撤回了。', {
    facts: [{ key: 'hidden', kind: 'preference', mode: 'adapt', value: '撤回' }],
  });
  assert.equal(verify(), null);
});

test('a local calendar answer needs one unambiguous timeline, distinct timestamps and exact labels', () => {
  const q = '山海读书会改期后是几月几日？';
  const lines = [
    '山海读书会原定2028年2月27日。',
    '山海读书会推后了三天。',
    '山海读书会又提前一天。',
  ];
  const rows = lines.map((value, at) => ({ value, at: at + 1 }));
  assert.equal(calculateEvidence(q, rows)?.answer, '2028年2月29日');
  for (const value of [
    '江南读书会又提前一天。',
    '山海读书会预计提前一天。',
    '又提前一天。',
    '山海读书会改到下午三点。',
    '山海读书会又提前一天，演讲另算。',
  ])
    assert.equal(calculateEvidence(q, [...rows.slice(0, 2), { value, at: 3 }]), undefined, value);
  assert.equal(calculateEvidence(q, [...rows, { at: 4, value: '不对，还是原计划。' }]), undefined);
  assert.equal(calculateEvidence(q, [rows[0], rows[1], { ...rows[2], at: 2 }]), undefined);
  assert.equal(calculateEvidence(q.replace('几日', '几日几点'), rows), undefined);
});

test('a changed duration precedes a separate phase, and competing changes do not get summed', () => {
  const q = '这批陶土几月几日几点可以开始上色？';
  const a = '陶土九月三十日下午五点开工，原计划晾晒十小时。';
  const b = '晾晒时间比原计划再多四个小时。';
  const c = '陶土晾晒后需冷却半个小时才能上色。';
  assert.match(scheduleHint(q, [a, b, c]), /=10月1日07:30/u);
  for (const change of [
    '晾晒时间比原计划再多四个小时以上。',
    '晾晒时间比原计划再多四个小时，后来又少了两小时。',
    '包装时间比原计划再多四个小时。',
    '晾晒时间也许比原计划再多四个小时。',
  ])
    assert.equal(scheduleHint(q, [a, change, c]), undefined, change);
  assert.equal(scheduleHint(q, [a, b, c.replace('后需', '同时需')]), undefined);
  assert.equal(scheduleHint(q, [a, b, c.replace('上色', '装箱')]), undefined);
});

test('a checked timeline uses signed shifts across leap day without assuming weekly recurrence', () => {
  const q = '体能复测最后定在二〇二八年几月几日几点？';
  const notes = [
    '体能复测原定二〇二八年三月二日上午七点。',
    '体能复测提前整整三天。',
    '体能复测在提前后的基础上又推迟二十五个小时。',
  ];
  const evidence = notes.map((quote, at) => ({ quote, id: 'line-' + at, at }));
  const data = {
    tentative: true,
    selectedSources: true,
    action: 'consider historical evidence',
    rateChecked: true,
    evidence: evidence.toReversed(),
  };
  const result = renderMemoryContext(data, q);
  assert.match(result, /=2028年2月29日08:00/u);
  assert.doesNotMatch(result, /按周期/u);
  assert.ok(notes.every((s) => result.includes(s)));
  assert.equal(renderMemoryContext(data, q, 12), '');
  assert.doesNotMatch(renderMemoryContext(data, q.replace('二〇二八', '2027')), /按日历/u);
  for (const extra of [{ rateChecked: false }, { sourceOrder: 'relevance' }, { attributed: true }])
    assert.doesNotMatch(renderMemoryContext({ ...data, ...extra }, q), /按日历/u);
  evidence[0].at = evidence[1].at;
  assert.doesNotMatch(renderMemoryContext(data, q), /按日历/u);
});

test('two revised durations are assigned to their own consecutive stages', () => {
  const q = '这批布料几月几日几点开始裁剪？';
  const start = '布料十二月三十一日晚上九点送到，原先约好泡四个小时。';
  const first = '布料浸泡时间加了三个小时。';
  const next = '布料一出缸就要晾晒九十分钟，晾完马上裁剪。';
  const last = '风大，晾晒时间缩短了十五分钟。';
  const hint = (a, b) => scheduleHint(q, [start, a, next, b]);
  assert.match(hint(first, last), /=1月1日05:15/u);
  assert.match(hint(first, '晾晒时间增加了十分钟。'), /=1月1日05:40/u);
  assert.equal(hint('布料漂洗时间加了三个小时。', last), undefined);
  for (const invalid of [
    '布料浸泡时间缩短了十五分钟。',
    '另一批布料晾晒时间缩短了十五分钟。',
    '晾晒时间预计缩短十五分钟。',
    '晾晒时间缩短了一百分钟。',
    '晾晒时间缩短了两小时。',
    '晾晒时间改为十五分钟。',
  ])
    assert.equal(hint(first, invalid), undefined, invalid);
});
