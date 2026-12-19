// These are generated invariants of the supported grammar. They do not
// measure language coverage, retrieval accuracy or end-to-end DSH quality.
import test from 'node:test';
import assert from 'node:assert/strict';
import { eventCalculation } from '../lib/language/event-calculation.js';
import { ownerEvidence } from '../lib/language/owner-evidence.js';
import { connectedFact } from '../lib/language/connected-facts.js';
const history = (...items) => items.map((value, at) => ({ value, at }));

test('weekday offsets agree with calendar dates for every starting day and offset', () => {
  const formatter = new Intl.DateTimeFormat('zh-CN', { weekday: 'long', timeZone: 'UTC' });
  const weekday = (day) => formatter.format(new Date(Date.UTC(2026, 0, day)));
  for (let start = 1; start <= 7; start++) {
    for (let delta = 1; delta <= 7; delta++) {
      const base = '我' + weekday(start) + '提交了作品。';
      const visit = '提交作品' + delta + '天后，我去参加了答辩。';
      const ask = '我去参加答辩是星期几？';
      const rows = history(base, visit);
      assert.equal(eventCalculation(ask, [...rows].reverse())?.answer, weekday(start + delta));
      assert.equal(eventCalculation(ask, history(base, visit.replace('作品', '材料'))), undefined);
      assert.equal(eventCalculation(ask, history(base, visit.replace('我', '同学'))), undefined);
    }
  }
});

test('a changed unit, an overdraw or a third transaction can never be used as the original balance', () => {
  const query = '我的抽屉里还剩几支铅笔？';
  for (let initial = 2; initial <= 18; initial++) {
    for (let removed = 1; removed <= 19; removed++) {
      const base = '我的抽屉里原来有' + initial + '支铅笔。';
      const debit = '我拿走了其中' + removed + '支，剩下的都在抽屉里。';
      const read = (...rows) => eventCalculation(query, history(base, ...rows))?.answer;
      assert.equal(read(debit), removed < initial ? initial - removed + '支' : undefined);
      assert.equal(read(debit.replace('支', '盒')), undefined);
      assert.equal(read(debit, '刚才又拿走了一支。'), undefined);
    }
  }
});

test('switching two owners changes the returned name independently of message order', () => {
  const labels = ['柚子', '春风', '松塔', '山月', '木槿', '晚霞'];
  for (const x of labels)
    for (const y of labels) {
      if (x === y) continue;
      const mine = '我家的扫地机叫' + x + '。';
      const other = '室友家的扫地机叫' + y + '。';
      for (const pair of [
        [mine, other],
        [other, mine],
      ]) {
        const result = ownerEvidence('我家的扫地机叫什么？', history(...pair));
        assert.equal(result?.answer, x);
        assert.deepEqual(
          result.evidence.map((r) => r.value),
          [mine],
        );
      }
    }
});

test('a roster resolves exactly one person regardless of the position of the assignment', () => {
  const jobs = ['接待', '清点', '布展', '检票'];
  const people = ['林月', '江海', '春雨', '小钟'];
  for (let shift = 0; shift < 4; shift++) {
    const roster = people.map((p, i) => p + '负责' + jobs[(i + shift) % 4]).join('，') + '。';
    for (const [j, task] of jobs.entries()) {
      const note = '我把相机交给了负责' + task + '的那位同事。';
      const who = '我把相机交给谁了？';
      const found = connectedFact(who, history(roster, note));
      assert.equal(found?.answer, people[(j - shift + 4) % 4]);
      assert.equal(
        connectedFact(who, history(roster, note, '另一位同事也负责' + task + '。')),
        undefined,
      );
    }
  }
});
