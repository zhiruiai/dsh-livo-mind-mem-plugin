import test from 'node:test';
import assert from 'node:assert/strict';
import { durationPlan } from '../lib/language/duration-plan.js';

test('shared availability uses the later start and earlier end, independent of record order', () => {
  for (const [q, a, b, end, start] of [
    [
      '周三我和小罗共同有空多少分钟',
      '我周三14:10到16:30有空',
      '小罗星期三15:05到17:00有空',
      990,
      905,
    ],
    [
      '许青和林宁周五的空闲时间重叠多久',
      '周五许青从下午两点到五点有空',
      '林宁周五下午三点一刻到四点半空闲',
      990,
      915,
    ],
    [
      '本周日小唐跟我有多少分钟都空闲',
      '我的空闲时间是这周天09:15至11:00',
      '小唐本周日的空档是10:30-12:00',
      660,
      630,
    ],
    [
      '我和小周今天同时有空多长时间',
      '今天我上午9点半到11点有空',
      '小周今天10:15至11:45有空',
      660,
      615,
    ],
    [
      '周一小吴与陈静共同空闲几分钟',
      '陈静周一上午十点至十一点空闲',
      '小吴周一11:00到12:30有空',
      660,
      660,
    ],
    [
      '周二小吴与陈静都能有空多久',
      '陈静周二的空闲时段是09:30到10:00',
      '小吴周二11:00至12:00有空',
      600,
      660,
    ],
    [
      '周四我和文静的共同空闲时间是多少分钟',
      '周四我下午2:15到4:30都有空',
      '文静周四的空档：15:20 至 17:00',
      990,
      920,
    ],
    [
      '刘莉和小郭周六的空档重叠了多久',
      '刘莉周六晚上7:30到9:00有空',
      '小郭周六19:45～20:00空闲',
      1200,
      1185,
    ],
  ]) {
    for (const lines of [
      [a, b],
      [b, a],
    ]) {
      const plan = durationPlan(q, lines);
      assert.equal(plan?.op, 'overlap', q);
      assert.equal(plan.left, end);
      assert.equal(plan.right, start);
      assert.equal(plan.unit, '分钟');
      assert.equal(plan.anchors.length, 2);
      for (const term of plan.anchors) {
        assert.ok(term !== '我' && lines.some((s) => s.includes(term)), term);
      }
    }
  }
});

test('an overlap needs two distinct people, one shared day and two definite free windows', () => {
  const q = '周三我和小罗共同有空多少分钟';
  const a = '我周三14:10到16:30有空';
  const b = '小罗周三15:05到17:00有空';
  for (const other of [
    a,
    '小罗周四15:05到17:00有空',
    '小罗下周三15:05到17:00有空',
    '小罗15:05到17:00有空',
    '小罗周三三点到五点有空',
    '小罗周三23:00到01:00有空',
    '小罗周三15:00到15:00有空',
    '小罗周三下午三点到上午五点有空',
    '小罗周三13:65到17:00有空',
    '小罗周三15:05到17:00没空',
    '小罗周三15:05到17:00可能有空',
    '小罗周三15:05到17:00开会',
    '小罗周三15:05到17:00和18:00到20:00有空',
    '小罗周三下午2:30到05:30有空',
    '小罗周三晚上2:30到5:00有空',
    '小罗周三上午9:00到下午2:60有空',
    '小罗周三9:15到16:00有空',
    '小罗周三15:05到17:00有空，后来取消了',
    '如果' + b,
    '朋友' + b,
  ])
    assert.equal(durationPlan(q, [a, other]), undefined, other);
  for (const other of [
    '周三我和小罗分别有空多少分钟',
    '周三我和小罗共同有空几小时',
    '周三我和小罗与小吴有空多久',
    '周三我和别人共同空闲多久',
    '周三我和我共同有空几分钟',
    '周三我和小刘共同有空几分钟',
    '周四我和小罗共同空闲多久',
    '周三我和小罗最早几点有空',
  ])
    assert.equal(durationPlan(other, [a, b]), undefined, other);
  for (const ambiguous of ['大家', '某人', '对方', '两人']) {
    assert.equal(
      durationPlan(q.replace('小罗', ambiguous), [a, b.replace('小罗', ambiguous)]),
      undefined,
    );
  }
});

test('a named report can narrow a shared activity only for that speaker and activity', () => {
  const q = '这周四我和方敏最多能一起拍摄多久';
  const mine = '本周四我只有下午一点半到五点有空，其他时间都排满了';
  const report = '跟我合作的方敏说，这周四她只有下午四点一刻到晚上六点能拍摄';
  for (const lines of [
    [mine, report],
    [report, mine],
  ]) {
    assert.deepEqual(durationPlan(q, lines), {
      op: 'overlap',
      left: 1020,
      right: 975,
      unit: '分钟',
      anchors: ['拍摄', '方敏'],
    });
  }
  for (const changed of [
    report.replace('拍摄', '开会'),
    report.replace('方敏', '陈兰'),
    report.replace('她', '小孙'),
    report.replace('她', '我'),
    report.replace('这周', '下周'),
    report.replace('她', '她可能'),
    report.replace('能拍摄', '有空'),
    report.replace('能拍摄', '不能拍摄'),
  ])
    assert.equal(durationPlan(q, [mine, changed]), undefined, changed);
  assert.equal(durationPlan(q, [mine.replace('有空', '能看电影'), report]), undefined);
  assert.equal(durationPlan(q, [mine.replace('排满了', '也有空'), report]), undefined);
  assert.equal(durationPlan(q.replace('拍摄', '看电影'), [mine, report]), undefined);
});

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
