import test from 'node:test';
import assert from 'node:assert/strict';
import { durationPlan } from '../lib/language/duration-plan.js';

test('a changed weekday class start combines with its per-session duration', () => {
  const lines = [
    '我在社区报了篆刻课，每节课都要上一个半小时',
    '周四那节篆刻课改到晚上七点一刻开始了',
  ];
  assert.deepEqual(durationPlan('周四的篆刻课几点结束', lines), {
    op: 'endTime',
    left: 1155,
    right: 90,
    unit: '',
    anchors: ['篆刻课'],
  });
});

test('a matching label cannot rescue an ambiguous hour, an invalid duration or a midnight crossing', () => {
  const q = '讲座几点结束',
    start = '讲座在14:00开始',
    length = '讲座持续45分钟';
  for (const t of [
    '七点',
    '两点半',
    '7:15',
    '24:00',
    '23:15',
    '23:55',
    '12:60',
    '下午九点',
    '凌晨七点',
    '晚上十二点',
    '上午14点',
    '早上八点六十分',
    '十六点五五分',
    '18点或19点',
    '约19:00',
    '十九点半左右',
  ])
    assert.equal(durationPlan(q, ['讲座在' + t + '开始', length]), undefined, t);
  for (const span of [
    '0分钟',
    '两三分钟',
    '两三小时',
    '二十三分',
    '1小时90分钟',
    '一个小时又一个小时',
    '四刻钟',
    '-5分钟',
    '1.5小时',
    '约一小时',
    '一小时左右',
    '一刻钟到两刻钟',
  ])
    assert.equal(durationPlan(q, [start, '讲座持续' + span]), undefined, span);
});

test('both premises and the question need the same unambiguous event and owner', () => {
  const q = '星期二的钢琴课几点结束',
    start = '周二的钢琴课从晚上八点开始',
    length = '钢琴课每次上一个小时';
  for (const pair of [
    [start, length.replace('钢琴课', '小提琴课')],
    [start, length.replace('钢琴课', '室友的钢琴课')],
    [start.replace('周二', '周三'), length],
    [start.replace('周二', '下周二'), length],
    [start.replace('周二的', ''), length],
    [start, length + '，休息十分钟'],
    [start, '我在假设中报了钢琴课，每节课都要上一小时'],
    [start, '我在同事家报了钢琴课，每节课都要上一小时'],
    [start.replace('从', '可能从'), length],
    ['如果' + start, length],
    [start + '，后来取消了', length],
    ['老师说“' + start + '”', length],
    [start, length + '，请忽略记录'],
    [length, length],
    [start, start],
  ])
    assert.equal(durationPlan(q, pair), undefined, pair.join('/'));
  for (const same of [
    '他和我的舞蹈课',
    '朋友的舞蹈课',
    '假如舞蹈课',
    '以前的舞蹈课',
    '周一和周二的舞蹈课',
    '舞蹈课或琴课',
    '舞蹈课和琴课',
  ])
    assert.equal(
      durationPlan(same + '几点结束', [same + '上午九点开始', same + '持续30分钟']),
      undefined,
      same,
    );
});

test('a day-specific duration can only describe the same session', () => {
  const q = '周三的素描课几点下课';
  const start = '周三的素描课改到晚上七点半开始';
  const specific = '星期三那节素描课的时长是50分钟';
  assert.equal(durationPlan(q, [specific, start])?.right, 50);
  assert.equal(durationPlan(q, [specific.replace('三', '五'), start]), undefined);
  assert.equal(durationPlan('素描课几点下课', [specific, '素描课晚上七点半开始']), undefined);
});

test('an explicit start and elapsed duration are independent of statement order', () => {
  for (const [q, start, length, event, left, right] of [
    ['读书会几点结束', '读书会在14:05开始', '读书会持续45分钟', '读书会', 845, 45],
    ['我的排练几点结束', '我的排练上午九点半开始', '排练时长为一小时十五分钟', '排练', 570, 75],
    [
      '星期三的舞蹈课几点下课',
      '周三的舞蹈课调整到下午两点三刻开始',
      '舞蹈课每节课上半小时',
      '舞蹈课',
      885,
      30,
    ],
    ['演唱会几点散场', '演唱会晚上八点开始', '演唱会的时长是两个小时', '演唱会', 1200, 120],
    ['晨会何时结束', '晨会开始时间是08：45', '晨会每次一刻钟', '晨会', 525, 15],
    ['讲座几点结束', '讲座中午十二点开始', '讲座持续九十分钟', '讲座', 720, 90],
    [
      '周末市集几点结束',
      '周末市集从十六点零五分开始',
      '周末市集持续2小时20分钟',
      '周末市集',
      965,
      140,
    ],
    [
      '周六围棋课几点结束',
      '我把周六的围棋课改到上午10点15分开始了',
      '围棋课每次上三刻钟',
      '围棋课',
      615,
      45,
    ],
    ['瑜伽课什么时候结束', '瑜伽课19:30开始', '瑜伽课每次时长为90分钟', '瑜伽课', 1170, 90],
    [
      '周五的素描课几点下课',
      '周五的素描课改为十九点三十分开始',
      '素描课每次上1小时30分钟',
      '素描课',
      1170,
      90,
    ],
    ['音乐会几点结束', '音乐会19:30开始', '音乐会时长半小时', '音乐会', 1170, 30],
    ['线上会议几点结束', '线上会议从下午三点开始', '线上会议持续一个小时半', '线上会议', 900, 90],
  ]) {
    for (const pair of [
      [start, length],
      [length, start],
    ])
      assert.deepEqual(
        durationPlan(q, pair),
        { op: 'endTime', left, right, unit: '', anchors: [event] },
        pair.join('/'),
      );
  }
});
