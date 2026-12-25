import assert from 'node:assert/strict';
import test from 'node:test';
import { groupCheck } from '../lib/answer/cross-reading.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';

function check(q, rows, proof) {
  for (const input of [rows.slice(0, 3), rows, rows.toReversed()]) {
    assert.equal(groupCheck(q, input), proof);
  }
  const evidence = rows.map((quote, i) => ({ id: String(i), at: i + 1, quote }));
  const context = renderMemoryContext(
    {
      action: 'explicit',
      reason: 'mind_evidence',
      tentative: true,
      selectedSources: true,
      evidence,
    },
    q,
    240,
  );
  for (const row of rows) assert(context.includes(JSON.stringify(row)), context);
  assert(context.includes(proof), context);
}

test('elapsed stages require an immediate handover to the named second step', () => {
  const q = '我周四那批瓷杯是下午几点出窑的？';
  const a = '我周四下午两点半开始给那批瓷杯做最后一次上釉。';
  const b = '周四那批瓷杯最后上釉了二十分钟，一结束我就送进电窑了。';
  const c = '周四那批瓷杯在电窑里烧了50分钟就出窑了。';
  const other = '我周四下午一点把陶碗送进了电窑。';
  check(q, [a, b, c, other], '14:30 + 20分钟 + 50分钟 = 15:40');
  for (const bad of [
    [a, b.replace('一结束我就', '结束后我'), c],
    [a, b.replace('上釉', '修整'), c],
    [a, b, c.replace('电窑', '气窑')],
    [a, b, c.replace('周四', '周五')],
    [a, b, c.replace('出窑', '停火')],
    [a, b, c.replace('烧了', '共用了')],
    [a, b, c, other.replace('陶碗', '瓷杯')],
    [a, b, c, a.replace('两点半', '一点')],
  ])
    assert.equal(groupCheck(q, bad), undefined, bad.join(''));
});

test('the next stage can be an operation with its own elapsed time', () => {
  const q = '我周四那批海报是上午几点完成的？';
  const a = '我周四上午九点开始给那批海报做校色。';
  const b = '周四那批海报校色了15分钟，一结束我就开始打印了。';
  const c = '周四那批海报打印用了30分钟就完成了。';
  assert.equal(groupCheck(q, [c, a, b]), '09:00 + 15分钟 + 30分钟 = 09:45');
  assert.equal(groupCheck(q, [a, b, c.replace('打印', '装订')]), undefined);
  assert.equal(groupCheck(q.replace('上午', '下午'), [a, b, c]), undefined);
});

test('wait for an actual departure uses the signed change to the ticket time', () => {
  const q = '去南城那天，从我到车站到开车一共等了几分钟？';
  const a = '去南城那天我早上7点50分就到了车站。';
  const b = '我去南城的车票上写着上午8点整开车。';
  const c = '去南城那趟车比票面时间晚了半小时才开。';
  const back = '从南城回来那天我下午4点到了车站。';
  check(q, [a, b, c, back], '08:00 + 30分钟 − 07:50 = 40分钟');
  const early = c.replace('晚了半小时才', '早了5分钟就');
  assert.equal(groupCheck(q, [b, early, a]), '08:00 − 5分钟 − 07:50 = 5分钟');
  for (const bad of [
    [a, b, c.replace('南城', '西城')],
    [a, b.replace('车票', '船票'), c],
    [a, b, c.replace('晚了', '可能晚了')],
    [a, b, early.replace('5分钟', '15分钟')],
    [a, b, c, back.replace('从南城回来', '去南城')],
    [a, b, c, c.replace('半小时', '一小时')],
  ])
    assert.equal(groupCheck(q, bad), undefined, bad.join(''));
});

test('an alternate origin is distinct from a second estimate of the same journey', () => {
  const q = '周日早上我去上素描课，最迟几点得从公寓出发？';
  const a = '我周日的素描课早上9点开始。';
  const b = '我上素描课得提前10分钟到教室签到。';
  const c = '周日我从公寓到素描教室正好要30分钟。';
  const other = '我从车站去素描教室只要5分钟。';
  check(q, [a, b, c, other], '09:00 − 10分钟 − 30分钟 = 08:20');
  assert.equal(groupCheck(q, [a, b.replace('素描课', '素描展'), c, other]), undefined);
  assert.equal(
    groupCheck(q, [
      a,
      b,
      c.replace('素描教室', '素描课器材店'),
      other.replace('素描教室', '素描课器材店'),
    ]),
    undefined,
  );
  assert.equal(groupCheck(q.replace('我', '朋友'), [a, b, c, other]), undefined);
  for (const bad of [
    other.replace('车站', '公寓'),
    other.replace('素描', '画展'),
    other.replace('只要', '大约要'),
    c.replace('30', '50'),
  ])
    assert.equal(groupCheck(q, [a, b, c, bad]), undefined, bad);
});
