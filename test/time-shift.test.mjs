import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMemoryContext } from '../lib/answer/presentation.js';

// The reader should see only a conditional calculation, in either recording order.
function check(q, original, notice, expected) {
  for (const lines of [
    [original, notice],
    [notice, original],
  ]) {
    const evidence = lines.map((quote, i) => ({ id: String(i + 1), at: i + 1, quote }));
    const text = renderMemoryContext({ tentative: true, selectedSources: true, evidence }, q);
    for (const quote of lines) assert.ok(text.includes(quote), text);
    if (expected) assert.ok(text.includes('若两条指同一事项，可核算：' + expected + '。'), text);
    else assert.doesNotMatch(text, /可核算| = /u);
  }
}

test('a definite reschedule can follow a separate explanation of a delay', () => {
  check(
    '调整以后，本周四上午木工讲座几点开始？',
    '我为这周四的木工讲座发了邀请，原计划上午十点四十二分开讲。',
    '工作人员说器材要晚点送来，本周四的木工讲座比原计划延后二十八分钟。',
    '10:42 + 28分钟 = 11:10',
  );
});

test('a plain start still needs one same-session change', () => {
  const q = '现在攀岩训练几点开始？';
  const base = '攀岩训练上午十点开始。';
  check(q, base, '攀岩训练延迟一刻钟。', '10:00 + 15分钟 = 10:15');
  check(q, '首场' + base, '末场攀岩训练延迟一刻钟。');
  check(q, base, '攀岩训练先延迟，后来又延迟一刻钟。');
  check(q, '这周日' + base, '上周日攀岩训练延迟一刻钟。');
  check(q, base, '原通知作废，攀岩训练延迟一刻钟。');
});

test('relative evenings bind both the original clock and the adjusted question', () => {
  const q = '今晚露天电影调整到几点开映？',
    base = '今晚的露天电影原定七点半开映。',
    notice = '学校发了通知，今晚的露天电影要比原计划提前一刻钟开始。';
  check(q, base, notice, '19:30 − 15分钟 = 19:15');
  for (const time of ['09:30', '上午九点', '18:05']) check(q, base.replace('七点半', time), notice);
  check(q, base, notice.replace('开始', '开讲'));
  check(q, base, notice.replace('今晚', '明晚'));
  check(q, base, notice.replace('今晚', ''));
  check(q, base, notice.replace('学校发了通知', '前排已经调整过一次'));
});

test('an explicitly morning service can supply the period of a witnessed arrival', () => {
  const q = '周四早上我在文峰广场等班车等了多久？';
  const start = '星期四早上我到文峰广场班车站，正好六点四十一分。';
  const end = '周四那趟早班车开到文峰广场，我上车时是七点零三分。';
  check(q, start, end, '07:03 − 06:41 = 22分钟');
  check(
    q,
    start.replace('我到文峰广场班车站', '我在文峰广场开始等车'),
    end,
    '07:03 − 06:41 = 22分钟',
  );
  check(q, start.replace('文峰广场', '文峰广场东站'), end);
  check(q, start, end.replace('文峰广场', '文峰广场南区'));
  check(q, start, end.replace('我上车', '我下车'));
  check(q, start, end.replace('周四', '次日'));
  check(q, start.replace('六点', '九点'), end);
  for (const changed of [
    end.replace('文峰广场', '文峰东站'),
    end.replace('文峰广场', '滨河广场'),
    end.replace('周四', '上周四'),
    end.replace('早班车', '班车'),
    end.replace('七点', '晚上七点'),
    end.replace('七点', '十九点'),
    end.replace('我上车', '小齐上车'),
    end.replace('早班车', '早班车预计'),
    '周四的早班车时刻表写着七点零三分到文峰广场。',
  ])
    check(q, start, changed);
  check(q.replace('文峰广场', '滨河广场'), start, end);
  check(q.replace('早上', '下午'), start, end);
  check(q.replace('周四', '周五'), start, end);
});

test('single exact schedule change can cross midnight either way', () => {
  const q = '周三夜航讲堂改到几点开讲？',
    base = '周三的夜航讲堂原定23:48开讲。',
    shift = '周三的夜航讲堂比原计划顺延半小时。';
  check(q, base, shift, '23:48 + 30分钟 = 次日00:18');
  check(
    '周一观测课几点开课？',
    '周一观测课原定凌晨零点十分开课。',
    '周一观测课比原计划提早二十五分钟。',
    '00:10 − 25分钟 = 前一天23:45',
  );
  for (const line of [
    shift.replace('顺延', '可能顺延'),
    shift.replace('顺延', '没有顺延'),
    shift.replace('顺延', '再顺延'),
    shift.replace('半小时', '半小时到一小时'),
    shift.replace('半小时', '半小时又推迟半小时'),
    '原通知已作废，' + shift,
    '先前已经推迟，' + shift,
    '如果下雨，' + shift,
    shift.replace('周三', '周三上午'),
    shift.replace('半小时', '一整天'),
  ])
    check(q, base, line);
  check(q, base.replace('23:48', '八点'), shift);
  check(q, '22:10集合，' + base, shift);
  check(q.replace('改到', '原定'), base, shift);
  check(q.replace('周三', '周三下午'), base, shift);
});

test('preserve dates and event modifiers in all three references', () => {
  const base = '这周六的城北羽毛球赛原定14:40开赛。';
  const q = '这周六的城北羽毛球赛改到几点开始？';
  const change = '本周六的城北羽毛球赛比原计划提前一刻钟开赛。';
  check(q, base, change, '14:40 − 15分钟 = 14:25');
  for (const notice of [
    change.replace('城北', '城西'),
    change.replace('城北', ''),
    change.replace('本周', '下周'),
    change.replace('周六', '周日'),
    change.replace('城北', '第一场城北'),
    change.replace('开赛', '入场'),
  ])
    check(q, base, notice);
  check(q.replace('城北', '城西'), base, change);
  check(q.replace('这周', '上周'), base, change);
  check(q, base.replace('开赛', '入场'), change);
  check(q, base.replace('城北', '城南'), change);
});
