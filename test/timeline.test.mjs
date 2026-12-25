import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMemoryContext } from '../lib/answer/presentation.js';

function read(question, quotes, clipped = -1, budget = 240) {
  const evidence = quotes.map((quote, i) => ({
    id: 'e' + i,
    at: i + 1,
    quote,
    sourceForm: i === clipped ? 'excerpt' : 'whole',
  }));
  const prompt = renderMemoryContext(
    { tentative: true, selectedSources: true, evidence },
    question,
    budget,
  );
  assert([...prompt].length <= budget);
  return prompt;
}

function checkEvidence(question, rows, expected, edits) {
  for (const lines of [rows, rows.toReversed()]) {
    const output = read(question, lines);
    assert.match(output, expected);
    assert(lines.every((line) => output.includes(line)));
    for (const i of lines.keys()) assert.doesNotMatch(read(question, lines, i), / = /u);
    assert.doesNotMatch(read(question, lines, -1, output.length - 1), / = /u);
  }
  for (const [i, from, to] of edits) {
    const changed = rows.with(i, rows[i].replace(from, to));
    assert.notEqual(changed[i], rows[i]);
    assert.doesNotMatch(read(question, changed), / = /u, changed[i]);
  }
}

test('two separately used coupons must refer to the same period and activity', () => {
  const q = '这个月我去陶艺馆，扣掉两次用券的时间，实际计费多少分钟？';
  const rows = [
    '陶艺馆这个月我有一次用积分券抵了四十分钟。',
    '这个月我在陶艺馆总共做了185分钟。',
    '这个月在陶艺馆另一次我用体验券抵了25分钟。',
  ];
  checkEvidence(q, rows, /185 − 40 − 25 = 120分钟/u, [
    [0, '有一次', '另一次'],
    [1, '陶艺馆', '绘画馆'],
    [2, '这个月', '上个月'],
    [0, '抵了', '可抵'],
    [1, '总共', '已经扣除后总共'],
    [2, '25分钟', '25分钟再加5分钟'],
  ]);
  assert.doesNotMatch(read(q.replace('两次', '一次'), rows), / = /u);
});

test('exclude one explicitly requested interruption from a bounded session', () => {
  const q = '昨天下午我在教室练琴，除去等老师开门的时间，共练了多少分钟？';
  const rows = [
    '昨天下午我在教室练琴一直到16点07分。',
    '昨天练琴中间只停了一次，等老师开门用了12分钟。',
    '昨天下午我在教室14点55分开始练琴。',
  ];
  checkEvidence(q, rows, /16:07 − 14:55 − 12分钟 = 60分钟/u, [
    [1, '等老师开门', '设备维修'],
    [0, '练琴', '唱歌'],
    [2, '下午', '上午'],
    [1, '一次', '两次'],
    [0, '16点', '14点'],
  ]);
});

test('free space requires one volume, unit and unambiguous changes', () => {
  const q = '我的备份盘，清理缓存再复制照片后还剩多少GiB空间？';
  const rows = [
    '备份盘原来剩下60GiB。',
    '备份盘清理缓存后释放了25GiB。',
    '复制照片占用了备份盘31GiB。',
  ];
  checkEvidence(q, rows, /60 \+ 25 − 31 = 54GiB/u, [
    [0, '原来', '目前'],
    [1, 'GiB', 'GB'],
    [1, '25', '大概25'],
    [2, '31', '131'],
    [2, '照片', '视频'],
    [2, '备份盘', '系统盘'],
    [2, '复制', '移动'],
  ]);
  assert.doesNotMatch(read(q, [...rows, '备份盘现在剩下13GiB。']), / = /u);
  assert.doesNotMatch(read(q, [...rows, '又删了5GiB。']), / = /u);
  assert.doesNotMatch(read(q.replace('GiB', 'GB'), rows), / = /u);
  assert.match(read(q, [...rows, '系统盘现在还剩下15GiB。']), / = 54GiB/u);
  assert.match(read(q, [...rows, '系统盘现在还剩下15GiB可用空间。']), / = 54GiB/u);
});

test('both named phases must run consecutively before adding a rollover', () => {
  const q = '周日晚上那次照片上传和同步都结束时，是星期几几点？';
  const rows = [
    '这次照片上传一完成就开始同步，同步用了半小时。',
    '周日晚上那次上传耗时16分钟。',
    '我周日23点36分开始了这次照片上传。',
  ];
  checkEvidence(q, rows, /周日23:36 \+ 16分钟 \+ 30分钟 = 周一00:22/u, [
    [0, '就开始', '稍后开始'],
    [0, '同步用了', '压缩用了'],
    [0, '照片上传', '视频上传'],
    [1, '上传', '下载'],
    [1, '周日', '周二'],
    [2, '23点36分', '上午10点36分'],
  ]);
  assert.doesNotMatch(read(q, [...rows, rows[1].replace('16', '10')]), / = /u);
});

test('preparation must finish at the requested entry rather than after the event', () => {
  const q = '今天下午那场讲座，我最迟几点开始准备才能进会场？';
  const rows = [
    '讲座前我需要留25分钟准备，准备好就立刻进会场。',
    '今天下午的讲座定在三点半开场。',
    '我需要在讲座开场前一刻钟进会场。',
    '讲座结束后我花12分钟收拾东西。',
  ];
  checkEvidence(q, rows, /15:30 − 15分钟 − 25分钟 = 14:50/u, [
    [0, '会场', '后台'],
    [1, '讲座', '演出'],
    [2, '开场前', '开场后'],
    [3, '结束后', '开始前'],
  ]);
});

test('active work excludes a single explicit pause and an earlier unrelated import', () => {
  const q = '昨天下午我在平板上给纪念册贴封面，扣除休息实际用了多少分钟？';
  const rows = [
    '昨天下午给纪念册贴封面时，我期间只停一次，休息了十三分钟。',
    '昨天下午我从14:35开始给纪念册贴封面。',
    '我昨天14:00开始往平板里导入纪念册。',
    '我昨天下午16:07给最后一本纪念册贴完了封面。',
  ];
  checkEvidence(q, rows, /16:07 − 14:35 − 13分钟 = 79分钟/u, [
    [0, '一次', '两次'],
    [1, '纪念册', '相册'],
    [2, '14:00', '15:00'],
    [3, '最后', '第'],
    [3, '贴完', '写完'],
  ]);
});

test('duplex sheets count each complete copy and require explicit treatment of odd pages', () => {
  const q = '这次年会的资料一共要用多少张纸？';
  const rows = [
    '年会的资料每份十六页。',
    '参加年会的有九人，每人要一份纸质资料。',
    '我给年会资料设的是双面打印，每张纸刚好印两页。',
    '年会的议程每份排了五页。',
  ];
  checkEvidence(q, rows, /8 × 9 = 72张/u, [
    [0, '十六', '十五'],
    [1, '一份', '两份'],
    [2, '双面', '单面'],
    [3, '议程', '资料'],
  ]);
  checkEvidence(
    q.replace('一共', '连封面在内一共'),
    [
      '年会资料正文每份15页，每面印一页，双面打印，每份另起一张纸。',
      '年会资料每份除了正文，还要单独加一张纸做封面。',
      '我要给年会印五份资料。',
    ],
    /9 × 5 = 45张/u,
    [
      [0, '另起', '不用另起'],
      [1, '一张', '两张'],
      [2, '年会', '展会'],
    ],
  );
});

test('an explicitly identified remainder uses elapsed minutes, independent of recall order', () => {
  const q = '昨晚在电影院看的正片有多少分钟？';
  const a = '昨晚我看的那场电影从18点48分开始放映。';
  const b = '昨晚那场电影到21点04分放映结束。';
  const c = '昨晚那场电影开头放了13分钟广告，其余时间全是正片。';
  for (const lines of [
    [a, b, c],
    [c, b, a],
    [b, c, a],
  ]) {
    assert.match(read(q, lines), /21:04 − 18:48 − 13分钟 = 123分钟/u);
    for (const i of [0, 1, 2]) assert.doesNotMatch(read(q, lines, i), / = /u);
  }
  for (const bad of [
    c.replace('正片', '花絮'),
    c.replace('全是', '大部分是'),
    c.replace('13', '约13'),
    c.replace('13', '140'),
    c.replace('电影', '音乐会'),
    c.replace('昨晚', '今晚'),
    c.replace('13分钟', '13分钟到16分钟'),
    c.replace('开头', '开始前'),
    c.replace('昨晚那场', '昨晚另一场'),
  ])
    assert.doesNotMatch(read(q, [a, b, bad]), / = /u, bad);
  assert.doesNotMatch(read(q, [a, b.replace('21点04', '01点04'), c]), / = /u);
  assert.doesNotMatch(read(q, [a, b, c, '昨晚那场电影中途还停了十分钟。']), / = /u);
  assert.doesNotMatch(read(q.replace('正片', '预告片'), [a, b, c]), / = /u);
  assert.doesNotMatch(read(q.replace('电影院', '电影节隔壁影院'), [a, b, c]), / = /u);
  assert.match(read('昨晚那场电影的正片有几分钟？', [a, b, c]), / = 123分钟/u);
  assert.doesNotMatch(read(q, [a, b, c], -1, 65), / = /u);
});

test('elapsed time less repeated pauses divided by the complete distance', () => {
  const q = '扣除休息，周三晨跑我平均每公里用了多少分钟？';
  const duration = '周三晨跑从出发到走完全程，连休息在内一共花了1小时18分钟。';
  const length = '周三我晨跑全程跑了12公里。';
  const pause = '周三晨跑我中途只歇了两次，每次3分钟。';
  for (const rows of [
    [length, pause, duration],
    [pause, duration, length],
  ]) {
    assert.match(read(q, rows), /\(78 − 2 × 3\) ÷ 12 = 6分钟\/公里/u);
  }
  assert.match(
    read(q.replace('公里', '千米'), [duration, length.replace('公里', '千米'), pause]),
    / = 6分钟\/千米/u,
  );
  for (const bad of [
    pause.replace('每次', '合计'),
    pause.replace('周三', '周六'),
    pause.replace('晨跑', '夜跑'),
    pause.replace('3分钟', '40分钟'),
    pause.replace('3分钟', '约3分钟'),
  ])
    assert.doesNotMatch(read(q, [duration, length, bad]), / = /u, bad);
  assert.doesNotMatch(read(q, [duration, length.replace('12公里', '12米'), pause]), / = /u);
  assert.doesNotMatch(read(q, [duration.replace('连休息在内', '不算休息'), length, pause]), / = /u);
  assert.doesNotMatch(read(q.replace('扣除', '包含'), [duration, length, pause]), / = /u);
});

test('two successive legs can cross midnight and Sunday without relying on recording order', () => {
  const q = '周日去徒步，我开始返程时是星期几几点？';
  const start = '周日我23点10分从东门出发去徒步。';
  const first = '这次徒步从东门走到山顶要35分钟。';
  const next = '周日去徒步，我到山顶后休息45分钟就开始返程。';
  for (const lines of [
    [next, start, first],
    [first, next, start],
    [start, first, next],
  ]) {
    assert.match(read(q, lines), /周日23:10 \+ 35分钟 \+ 45分钟 = 周一00:30/u);
    assert.doesNotMatch(read(q, lines, 1), / = /u);
  }
  assert.match(read(q, [start.replace('23点', '20点'), first, next]), / = 周日21:30/u);
  assert.match(
    read(q, [start.replace('23点10分', '23:00'), first, next.replace('45分钟', '25分钟')]),
    / = 周一00:00/u,
  );
  assert.doesNotMatch(read(q, [start, first, next.replace('45分钟', '1420分钟')]), / = /u);
  for (const bad of [
    first.replace('东门', '西门'),
    first.replace('山顶', '山腰'),
    first.replace('山顶', '新山顶'),
    first.replace('35分钟', '35到40分钟'),
    first.replace('35分钟', '大约35分钟'),
    first.replace('要', '往返要'),
    first.replace('这次', '上次'),
    first.replace('徒步', '骑行'),
    first.replace('35分钟', '35分钟，后来取消了'),
  ])
    assert.doesNotMatch(read(q, [start, bad, next]), / = /u, bad);
  for (const bad of [
    next.replace('周日', '周五'),
    next.replace('返程', '观景'),
    next.replace('到山顶后', '到山顶前'),
    next.replace('休息', '共计'),
  ])
    assert.doesNotMatch(read(q, [start, first, bad]), / = /u, bad);
  assert.doesNotMatch(read(q, [start, first, next, '周日徒步还要停留10分钟。']), / = /u);
  assert.doesNotMatch(read(q.replace('开始返程', '到山顶'), [start, first, next]), / = /u);
});

test('an ordinal start counts complete intervals before my turn in the named session', () => {
  const q = '按今天下午的钢琴试音安排，几点轮到我开始试音？';
  const rank = '今天下午的钢琴试音，我排在第四个。';
  const first = '今天下午第一位选手的钢琴试音从14点48分开始。';
  const gap = '今天下午的钢琴试音连着排，每隔17分钟就轮到下一位，换人的时间也算在里面。';
  const other = '今天上午的钢琴试音从九点开始。';
  for (const rows of [
    [first, gap, rank],
    [rank, other, first, gap],
  ]) {
    const hint = read(q, rows);
    assert.match(hint, /14:48 \+ \(4 − 1\) × 17分钟 = 15:39/u);
    assert(rows.every((s) => hint.includes(s)));
    for (const i of rows.keys()) assert.doesNotMatch(read(q, rows, i), / = /u);
    assert.doesNotMatch(read(q, rows, -1, hint.length - 1), / = /u);
  }
  for (const bad of [
    gap.replace('下午', '上午'),
    gap.replace('钢琴', '小提琴'),
    gap.replace('17分钟', '17秒'),
    gap.replace('17分钟', '约17分钟'),
    gap.replace('下一位', '下一组'),
    gap.replace('也算在里面', '另算'),
    gap.replace('17分钟', '2小时'),
  ])
    assert.doesNotMatch(read(q, [first, rank, bad]), / = /u, bad);
  for (const extra of [
    other.replace('上午', '下午').replace('九点', '三点'),
    other.replace('九点', '14:00'),
    rank.replace('四', '五'),
    '今天下午的钢琴试音中间休息五分钟。',
  ])
    assert.doesNotMatch(read(q, [rank, first, gap, extra]), / = /u, extra);
  assert.doesNotMatch(read(q.replace('开始试音', '结束试音'), [first, gap, rank]), / = /u);
  assert.doesNotMatch(read(q, [first.replace('第一', '第二'), gap, rank]), / = /u);
  assert.doesNotMatch(read(q, [first, gap, rank.replace('个', '组')]), / = /u);
});

test('only immediate serial changes justify adding one full duration per item', () => {
  const q = '星期天晚上开始给羊毛外套烘干，最后一件烘好时是周几几点？';
  const first = '周日晚上我从22点40分开始给第一件羊毛外套烘干。';
  const count = '周日晚上要烘的羊毛外套一共四件，我用单台烘干机烘干一件立刻换下一件。';
  const each = '周日晚上这批羊毛外套每件都要烘23分钟才干。';
  for (const rows of [
    [first, count, each],
    [count, each, first],
  ]) {
    const hint = read(q, rows);
    assert.match(hint, /周日22:40 \+ 4 × 23分钟 = 周一00:12/u);
    for (const i of rows.keys()) assert.doesNotMatch(read(q, rows, i), / = /u);
    assert.doesNotMatch(read(q, rows, -1, hint.length - 1), / = /u);
  }
  assert.match(read(q, [first, count, each.replace('23', '20')]), / = 周一00:00/u);
  assert.match(read(q, [first, count, each.replace('23', '15')]), / = 周日23:40/u);
  assert.match(read(q, [first, count.replace('用单台烘干机', '依次'), each]), / = 周一00:12/u);
  for (const bad of [
    count.replace('四件', '四批'),
    count.replace('单台', '两台'),
    count.replace('用单台烘干机', ''),
    count.replace('用单台烘干机', '同时'),
    count.replace('立刻', '稍后'),
    count.replace('立刻换下一件', '再休息五分钟'),
    count.replace('周日', '周六'),
    count.replace('羊毛', '纯棉'),
    count.split('，')[0],
  ])
    assert.doesNotMatch(read(q, [first, bad, each]), / = /u, bad);
  for (const bad of [
    each.replace('每件', '每批'),
    each.replace('23分钟', '23秒'),
    each.replace('23分钟', '至少23分钟'),
    each.replace('23分钟', '6小时'),
    each.replace('烘', '晾'),
  ])
    assert.doesNotMatch(read(q, [first, count, bad]), / = /u, bad);
  assert.doesNotMatch(read(q, [first.replace('第一', '第二'), count, each]), / = /u);
  assert.doesNotMatch(read(q.replace('烘好', '洗好'), [first, count, each]), / = /u);
  assert.doesNotMatch(read(q, [first, count, each, each.replace('23', '31')]), / = /u);
  const other = '纯棉的外套每件要烘31分钟。';
  assert.match(read(q, [first, other, count, each]), / = 周一00:12/u);
  for (const subject of ['羊毛', '我的', '这批', '备用', '同款', '羊毛混纺'])
    assert.doesNotMatch(read(q, [first, other.replace('纯棉', subject), count, each]), / = /u);
});
