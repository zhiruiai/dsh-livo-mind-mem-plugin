import assert from 'node:assert/strict';
import test from 'node:test';
import { asksGroupShare, groupShare } from '../lib/language/group-share.js';

const rows = (...lines) => lines.map((value, at) => ({ id: 's' + at, value, at }));
const q = '这次夏令营一共有多少人？';
const groups = '这次夏令营的志愿者一共分成了三组。';
const size = '这次夏令营的志愿者每组有六人。';
const ratio = '这次夏令营的志愿者占总人数的30%。';

test('a headcount needs a plan only when the same event has a grouping or share clue', () => {
  for (const line of [groups, size, ratio]) assert(asksGroupShare(q, [line]));
  assert(!asksGroupShare(q));
  assert(!asksGroupShare(q, ['这次夏令营一共60人。', '这次冬令营的志愿者分成了三组。']));
  assert(!asksGroupShare(q, [ratio.replace('夏令营', '夏令营分营')]));
  assert(!asksGroupShare('这次夏令营每组有几人？', [groups, size, ratio]));
});

test('the inverse share keeps exactly three originals in time order, independent of role order', () => {
  const [a, b, c, d, e] = rows('校车停在东门。', ratio, '我买了三本书。', size, groups);
  assert.deepEqual(groupShare(q, [e, c, d, b, a, { at: 5, value: q }]), {
    evidence: [b, d, e],
    anchors: ['夏令营', '志愿者'],
    includeSince: b.at,
    answer: '60人',
    calculation: '3 × 6 ÷ 30% = 60',
  });
  const seminar = rows(
    '本次读书会的学员分为两支小队。',
    '本次读书会的学员每队有5名学员。',
    '本次读书会的学员人数占总人数的三分之二。',
  );
  assert.equal(
    groupShare('本次读书会的总人数是多少？', seminar)?.calculation,
    '2 × 5 ÷ (2/3) = 15',
  );
  for (const fraction of ['百分之三十', '30％', '十分之三']) {
    const proof = groupShare(q, rows(groups, size, ratio.replace('30%', fraction)));
    assert.equal(proof?.answer, '60人');
  }
});

test('only exact integer headcounts satisfy the inverse percentage', () => {
  for (let percent = 1; percent < 100; percent++) {
    const inputs = rows(groups, size, ratio.replace('30%', percent + '%'));
    const actual = groupShare(q, inputs)?.answer;
    const expected = (3 * 6 * 100) / percent;
    assert.equal(actual, Number.isInteger(expected) ? expected + '人' : undefined, percent + '%');
  }
});

test('all counts and ratios refer to the same exact event, subgroup, grouping unit and whole', () => {
  const proof = [groups, size, ratio];
  for (const premise of proof) {
    for (const bad of [
      premise.replace('这次', '上次'),
      premise.replace('夏令营', '夏令营分营'),
      premise.replace('志愿者', '工作人员'),
      '如果' + premise,
      '同事说' + premise,
      premise + '帮我转发。',
    ]) {
      const changed = proof.map((s) => (s === premise ? bad : s));
      assert.equal(groupShare(q, rows(...changed)), undefined, bad);
    }
    assert.equal(groupShare(q, rows(...proof.filter((s) => s !== premise))), undefined);
  }
  for (const bad of [
    '每队有六人',
    '每组有六名老师',
    '每组最多六人',
    '平均每组有六人',
    '每组有一百二人',
  ]) {
    assert.equal(
      groupShare(q, rows(groups, size.replace('每组有六人', bad), ratio)),
      undefined,
      bad,
    );
  }
  assert.equal(groupShare(q, rows(groups, size, ratio.replace('总人数', '报名人数'))), undefined);
  for (const fraction of ['0%', '09%', '33%', '130%', '四分之五', '零分之三', '约30%']) {
    assert.equal(
      groupShare(q, rows(groups, size, ratio.replace('30%', fraction))),
      undefined,
      fraction,
    );
  }
});

test('duplicate, conflicting or untraceable premises cannot establish a headcount', () => {
  const proof = rows(groups, size, ratio);
  for (const other of [
    '我今天去骑车。',
    '本次运动会的选手已经组队。',
    '这次读书会的出席率是80%。',
  ]) {
    assert.equal(groupShare(q, [...proof, { at: 4, value: other }])?.answer, '60人', other);
  }
  for (const change of [
    ratio,
    groups.replace('三组', '四组'),
    '人数有误。',
    '有一组只有五人。',
    '又来了两位。',
    '刚才那条不算。',
    '上面那条不对。',
    '其实占了20%。',
    '本次运动会的选手已经组队，上面的数据不对。',
  ]) {
    assert.equal(groupShare(q, [...proof, { at: 4, value: change }]), undefined, change);
  }
  for (const at of [1, NaN, 1.5]) {
    assert.equal(groupShare(q, [proof[0], proof[1], { value: ratio, at }]), undefined);
  }
});
