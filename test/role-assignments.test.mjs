import assert from 'node:assert/strict';
import test from 'node:test';
import { roleAssignment } from '../lib/language/role-assignments.js';

const observed = (...sources) => sources.map((value, i) => ({ id: i + 1, value, at: i + 1 }));
const question = '按原来的分工，这一期青舟周刊的封面照片谁来选？';
const rule = '青舟周刊的封面照片由当期摄影师选定。';
const lineup = '这一期由岑雨采访，苏晴摄影，陈羽整理目录。';

test('a dated handover needs one prior project, the exact item and an unambiguous recipient', () => {
  const before = '天文社观测时，黎森保管望远镜，唐旭管登记簿。';
  const transfer = '从本周起，望远镜交给了李安，登记簿仍由唐旭保管。';
  const q = '望远镜现在找谁拿？';
  const rows = observed(before, transfer, q);
  check(q, rows, '李安', [rows[1], rows[0]]);
  const explicit = observed(before, '从今天起望远镜由张晓保管。');
  check('望远镜目前在谁手里？', explicit, '张晓', [explicit[1], explicit[0]]);
  for (const sources of [
    [transfer],
    [transfer, before],
    [before, '从今起望远镜由黄佳处理。'],
    [before, '从本周起望远镜交给了李安，周末送回来。'],
    [before, '从今天起望远镜交给了李安，望远镜还归黎森管。'],
    [before, '从今天起望远镜交给了李安临时代管。'],
    [before, transfer, '观鸟社活动时，冯培保管望远镜。'],
    [before, transfer, '望远镜的交接撤销了。'],
    [before, transfer, '从现在起望远镜交给了赵乐。'],
  ])
    assert.equal(roleAssignment(q, observed(...sources))?.answer, undefined, sources.join(' '));
  assert.equal(roleAssignment('我今天要去观鸟社，' + q, rows)?.answer, undefined);
  rows[1].at = rows[0].at;
  assert.equal(roleAssignment(q, rows), 'conflict');
});

function check(q, rows, answer, evidence) {
  for (const order of [rows, [...rows].reverse()]) {
    const result = roleAssignment(q, order);
    assert.equal(result?.answer, answer, q);
    assert.deepEqual(result.evidence, evidence);
    assert.ok(result.anchors.length >= 1 && result.anchors.length <= 2);
    assert.ok(result.anchors.every((s) => s.length > 0 && s.length <= 20));
    assert.ok(evidence.every((r) => result.anchors.some((s) => r.value.includes(s))));
    assert.equal(roleAssignment(q, evidence)?.answer, answer);
  }
}

test('only the holder of the matching job in this edition can perform the specified duty', () => {
  const rows = observed(rule, '上一期由关嘉摄影，梁雨采访。', lineup, question);
  check(question, rows, '苏晴', [rows[0], rows[2]]);
  const show = observed(
    '青蓝演出的背景音乐由当场主持人确认。',
    '青蓝演出本场由林秋摄影，程澜负责主持。',
    '本场黄鹂演出由肖慧主持，陆山摄影。',
  );
  check('本场青蓝演出的背景音乐由谁确认？', show, '程澜', show.slice(0, 2));
});

test('no guesses from a competing project, old, uncertain, withdrawn or changed job', () => {
  for (const extra of [
    '另一周刊的文稿由当期主编审核。',
    '本期由何静摄影，苏晴整理目录。',
    '本期的摄影师是冯轩。',
    '这一期由马涛采访，左琳整理目录。',
    '本期摄影师的任命已撤回。',
    '本期已经改由郑芸摄影。',
    '封面照片改由主编选择。',
    '青舟周刊的分工已作废。',
  ])
    assert.equal(roleAssignment(question, observed(rule, lineup, extra)), 'conflict', extra);
  for (const replacement of [
    '上期由周朗摄影，蓝冰采访。',
    '下一期由周朗摄影，蓝冰采访。',
    '假如本期由周朗摄影，蓝冰采访。',
    '这一期由他摄影，蓝冰采访。',
    '这一期由张芊协助摄影，蓝冰采访。',
    '本期由朱颖摄影，苏晴摄影。',
    '本期由许雯、苏晴摄影，蓝冰采访。',
    '听说本期由周朗摄影，蓝冰采访。',
    '这一期由周朗摄影吗？',
    '本期绿洲报由陈风摄影，叶芸采访。',
  ])
    assert.equal(
      roleAssignment(question, observed(rule, replacement))?.answer,
      undefined,
      replacement,
    );
  assert.equal(roleAssignment(question, observed(lineup, rule))?.answer, undefined);
  assert.equal(
    roleAssignment(question.replace('谁来选', '谁来拍摄'), observed(rule, lineup)),
    undefined,
  );
  assert.equal(
    roleAssignment(question.replace('这一期', '上一期'), observed(rule, lineup)),
    undefined,
  );
});

test('a helper is not the person assigned to a neighboring task at an event', () => {
  const rows = observed(
    '在明湖北区的运动会上，袁亮管观众登记，丁岚管选手登记。',
    '袁亮还帮丁岚搬过箱子。',
    '在社区运动会上，杨露管选手登记，安然管物资登记。',
  );
  const q = '有位同学想在运动会上登记选手，应该找哪位负责人？';
  check(q, rows, '丁岚', [rows[0]]);
  check('在明湖北区的运动会上，谁负责选手登记？', rows, '丁岚', [rows[0]]);
  check('运动会上登记观众找谁？', rows, '袁亮', [rows[0]]);
  const other = observed('书展现场，余辉负责书签发放，王清负责门票发放。');
  check('在书展现场发放门票，该找谁？', other, '王清', other);
  for (const line of [
    '在运动会上，王涛负责选手登记，陈东负责场地登记。',
    '在青藤学校的运动会上，李华负责器材发放，肖钰负责场地登记。',
    '选手登记已改由张琦负责。',
    '运动会的分工已撤销。',
  ])
    assert.equal(roleAssignment(q, observed(rows[0].value, line)), 'conflict', line);
  assert.equal(roleAssignment(q.replace('选手', '裁判'), rows)?.answer, undefined);
  assert.equal(roleAssignment(q.replace('运动会', '秋季运动会'), rows)?.answer, undefined);
  assert.equal(roleAssignment('如果' + q, rows), undefined);
  assert.equal(roleAssignment(q + '请帮我联系她。', rows), undefined);
});
