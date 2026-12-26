import assert from 'node:assert/strict';
import test from 'node:test';
import { namedSeries } from '../lib/retrieval/evidence-pair.js';

function verify(query, notes, rivals) {
  const rows = (values) => values.map((value, at) => ({ value, at }));
  const result = namedSeries(query, rows(notes).reverse());
  assert.deepEqual(result?.evidence, rows(notes));
  assert.equal(result.includeSince, 0);
  for (const other of [...rivals, [...notes, '刚才那条作废了。']])
    assert.equal(namedSeries(query, rows(other)), undefined);
}

test('a milestone can supply its own ordinal next to one skip and a weekly rule', () => {
  const rule = '插画课每周一和周三各一次。';
  const first = '插画班第一节是4月1日星期一。';
  const skip = '插画社4月3日停课一次。';
  const goal = '插画老师说第五次上课要提交作品。';
  verify(
    '插画班几月几日提交作品？',
    [rule, first, skip, goal],
    [
      [rule, first, goal, '插画课每周五还有一节。'],
      [rule, first, skip, goal.replace('插画', '摄影')],
      [rule, first, skip, goal.replace('提交作品', '展示模型')],
      [rule, first, skip, goal.replace('第五次', '第一次')],
    ],
  );
});

test('weekends in a rotation rule do not compete with the weekday of the first shift', () => {
  const first = '巡逻的第一次执勤从周一开始。';
  const rule = '巡逻每五天一次，周末照排。';
  const goal = '第四次巡逻要归还装备。';
  verify(
    '巡逻队星期几归还装备？',
    [first, rule, goal],
    [
      [first, rule.replace('周末照排', '周四开始'), goal],
      [first, rule, goal.replace('第四次', '同事第四次')],
    ],
  );
});

test('a prior year clock needs two same-subject stages and an additional shared object', () => {
  const first = '去年12月31日晚上8点，我把样品放入恒温箱。';
  const stage = '这批样品在恒温箱要加热七小时。';
  const end = '这批样品离开恒温箱后还要静置三小时才能封装。';
  verify(
    '这批样品几月几日几点才能封装？',
    [first, stage, end],
    [
      [first, stage, end.replace('恒温箱', '水浴锅')],
      [first, stage.replace('这批', '上批'), end],
      [first, stage, end.replace('这批', '今年这批')],
    ],
  );
});
