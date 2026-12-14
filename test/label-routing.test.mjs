import assert from 'node:assert/strict';
import test from 'node:test';
import { labelRoute } from '../lib/language/label-routing.js';

const query = '活动结束后，按展厅的规则，画笔应该放在哪里？';
const policy = '展厅的工具按标签颜色归位，紫标放在木箱，绿标收进铁柜。';
const labels = '我刚给画笔贴了绿标，给油画笔贴了紫标。';
const otherPolicy = '阅览室的工具按标签存放，绿标放在书架，紫标放入侧柜。';
const rows = (...sources) => sources.map((value, i) => ({ value, at: i + 1, id: 'row' + i }));

function verify(q, input, answer, evidence) {
  for (const order of [input, [...input].reverse()]) {
    const route = labelRoute(q, order);
    assert.equal(route?.answer, answer, q);
    assert.deepEqual(route.evidence, evidence);
    assert.ok(route.anchors.length <= 2 && route.anchors.every((s) => s.length && s.length <= 20));
    assert.ok(evidence.every((r) => route.anchors.some((s) => r.value.includes(s))));
    assert.equal(labelRoute(q, route.evidence)?.answer, answer);
  }
}

test('storage destinations follow the exact item and label, independent of list order', () => {
  const input = rows(policy, labels, query);
  verify(query, input, '铁柜', input.slice(0, 2));
  verify(query, [...input, { value: '我给油画笔改贴了金标。', at: 4 }], '铁柜', input.slice(0, 2));
  verify('按照展厅的规矩，油画笔收何处？', input, '木箱', input.slice(0, 2));
  assert.equal(labelRoute(query, rows(policy, '给油画笔贴了绿标。')), undefined);
  assert.equal(labelRoute(query, rows(policy, '我给画笔贴了浅绿标。')), undefined);
  assert.equal(labelRoute(query, rows(policy, '画笔的颜色是绿标。')), undefined);
  assert.equal(labelRoute(query, rows(policy)), undefined);
  assert.equal(labelRoute(query, rows(labels)), undefined);
});

test('classification, marking and object color are independent attributes', () => {
  for (const [q, policy, assignment, answer] of [
    [
      '根据资料室的规定，验收单该归档到哪里？',
      '资料室的文件按类别归档：票据类存放在一号柜，合同类放入红盒。',
      '资料室的验收单属于合同类。',
      '红盒',
    ],
    [
      '在茶室，茶杯应该收进哪儿？',
      '茶室的餐具按标记收纳，圆点标放入竹篮，方块标放在瓷盘。',
      '我把茶室的茶杯标记为圆点标。',
      '竹篮',
    ],
    [
      '按社团的规定，围巾放哪？',
      '社团的衣物按颜色摆放，红色放到左柜，白色存入右柜。',
      '围巾的颜色是白色。',
      '右柜',
    ],
  ]) {
    const input = rows(policy, assignment);
    verify(q, input, answer, input);
  }
});

test('ambiguous labels require explicit project attribution', () => {
  assert.equal(labelRoute(query, rows(policy, otherPolicy, labels)), 'conflict');
  const input = rows(
    policy,
    otherPolicy,
    '我给展厅的画笔贴上了紫标。',
    '阅览室的画笔的标签是绿标。',
  );
  verify(query, input, '木箱', [input[0], input[2]]);
  verify('按阅览室的规则，画笔放哪里？', input, '书架', [input[1], input[3]]);
  assert.equal(labelRoute(query, rows(policy, '我给阅览室的画笔贴了绿标。')), undefined);
});

test('only a dated explicit relabel replaces the original assignment', () => {
  const input = rows(policy, labels, '我给画笔改贴了紫标。');
  verify(query, input, '木箱', [input[0], input[2]]);
  input[2].at = input[1].at;
  assert.equal(labelRoute(query, input), 'conflict');
  for (const change of [
    '给画笔贴了紫标。',
    '绿标改放侧柜。',
    '展厅的规则已作废。',
    '画笔的标签已经撕掉了。',
    '我撤回画笔的分配。',
    '画笔不能再放在铁柜。',
    '给画笔贴了绿标，实际改放到侧柜。',
    '给画笔贴了绿标，但这件另有安排。',
    '画笔的分配请别告诉同事。',
    '展厅的工具按标签归位，绿标放在墙柜。',
  ])
    assert.equal(labelRoute(query, rows(policy, labels, change)), 'conflict', change);
});

test('private, hypothetical or ambiguous sources cannot provide a route or authorize an action', () => {
  for (const pair of [
    [policy, '如果给画笔贴了绿标。'],
    [policy, '给画笔贴了绿标，不要公开。'],
    [policy, '给画笔贴了绿标，密码是示例。'],
    [policy, '给画笔贴了绿标吗？'],
    ['展厅的工具按标签存放，绿标放在左柜，绿标收进右柜。', labels],
    ['展厅的工具按标签存放，绿标放在左柜或右柜。', labels],
    ['展厅的工具按标签存放，绿标放在保密柜。', labels],
    ['展厅的工具按标签发放，绿标送到接待处。', labels],
  ])
    assert.equal(labelRoute(query, rows(...pair))?.answer, undefined);
  for (const q of [
    '画笔放哪？',
    '按展厅的规则，画笔寄到哪里？',
    '画笔上次放在哪里？',
    '按展厅的规则，画笔归档到哪里？',
    '如果' + query,
    query + '帮我把它收好。',
  ])
    assert.equal(labelRoute(q, rows(policy, labels)), undefined);
});
