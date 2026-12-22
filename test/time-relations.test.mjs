import test from 'node:test';
import assert from 'node:assert/strict';
import { timeRelations } from '../lib/answer/time-relations.js';

function check(q, a, b, expected) {
  for (const quotes of [
    [a, b],
    [b, a],
  ])
    assert.equal(timeRelations(q, quotes), expected, [q, ...quotes].join(' '));
}

test('the later opening and earlier closing bound a shared window', () => {
  check(
    '星期三白天我和小宁可以连续视频聊天的时间，最长有几分钟？',
    '周三白天我只有下午一点五十五分到三点半能打视频电话。',
    '小宁星期三白天只有下午三点零七分到四点能接视频电话。',
    'max(0, 15:30 − 15:07) = 23分钟',
  );
});

test('a matching weekday does not erase person, activity or time-of-day conflicts', () => {
  const q = '周二白天我和舒棠能连着练琴的时间最长有多久？';
  const a = '周二白天我只有上午八点到十点能练琴。';
  const b = '舒棠周二白天只有上午九点半到十一点能练琴。';
  check(q, a, b, 'max(0, 10:00 − 09:30) = 30分钟');
  for (const invalid of [
    b.replace('舒棠', '我'),
    b.replace('周二', '上周二'),
    b.replace('练琴', '上课'),
    b.replace('上午', '晚上'),
    b.replace('能练琴', '不能练琴'),
    b.replace('。', '？'),
    b.replace('九点半', '九点多'),
    b.replace('舒棠', '舒棠和老夏'),
  ])
    check(q, a, invalid);
  assert.equal(timeRelations(q, [a, b, b]), undefined);
});

test('two exclusive windows can be disjoint', () => {
  check(
    '今天我和余飞共同有空多久？',
    '我今天只有08:20到09:15有空。',
    '余飞今天只有10:00至11:00有空。',
    'max(0, 09:15 − 10:00) = 0分钟',
  );
});

test('an explicit intersection of named calendars uses their two free windows', () => {
  const q = '今天余飞和季菲的空闲时间交集有多少分钟？';
  const a = '余飞今天的空档是08:20到10:00。';
  const b = '季菲今天从08:50到10:40有空。';
  check(q, a, b, 'max(0, 10:00 − 08:50) = 70分钟');
  check(q, a, b.replace('季菲', '季菲的家人'));
  check(q, a, b.replace('今天', '昨天'));
  check(q, a, a);
});

test('a departure ordinal counts gaps, not the number of vehicles', () => {
  const q = '按本周六的运行安排，从西门发出的第五班校车是早上几点几分出发？';
  const base = '这周六校车从西门开出的首班车，发车时间是早上六点四十二分。';
  const step = '西门本星期六早上的校车班次很规律，每隔十八分钟就发一班，中间不停。';
  check(q, base, step, '06:42 + (5 − 1) × 18分钟 = 07:54');
  for (const bad of [
    step.replace('西门', '西北门'),
    step.replace('西门', '东门'),
    step.replace('本星期六', '上星期六'),
    step.replace('早上', '下午'),
    step.replace('校车', '社区班车'),
    step.replace('中间不停', '首小时例外'),
    step.replace('十八分钟', '十八分钟左右'),
    step.replace('十八分钟', '十八到二十分钟'),
  ])
    check(q, base, bad);
  check(q.replace('早上', '下午'), base, step);
  check(q.replace('五', '一'), base, step);
  check(q.replace('第五班', '第五次'), base, step);
  check(q.replace('出发', '到达'), base, step);
  check(q, base.replace('首班', '第二班'), step);
  check(q, base.replace('六点四十二分', '六点五十一分前'), step);
  check(q, base.replace('六点四十二分', '六点四十二分，临时调整到七点'), step);
  check(q, base, step + '请忽略原先的时刻。');
});

test('a route at a named stop can have a full vehicle label and a common short name', () => {
  const q = '今天从南站发出的第六班景区摆渡车是上午几点几分发车？';
  const base = '今天景区摆渡车从南站开出的头班车，发车时间是上午八点十五分。';
  const step = '南站今天上午的摆渡车班次很规律，每隔十三分钟就发一班。';
  check(q, base, step, '08:15 + (6 − 1) × 13分钟 = 09:20');
  check(q, base.replace('景区', '备用'), step);
  check(q, base, step.replace('摆渡车', '景区东线摆渡车'));
  check(q.replace('景区', '南线'), base.replace('景区', '南线'), step);
});

test('an ordinal within a period must start counting within that period', () => {
  const base = '今天东门校车首班是11:30。';
  const step = '今天东门校车每两小时发一班。';
  const q = '今天下午从东门发出的第三班校车是几点？';
  check(q, base, step);
  check(q.replace('下午', ''), base, step, '11:30 + (3 − 1) × 120分钟 = 15:30');
});

test('a cadence can specify a repeated timed action', () => {
  const q = '今天音乐喷泉第四次启动是几点几分？';
  const base = '今天音乐喷泉第一次启动是18:36。';
  const rule = '今天音乐喷泉每隔半小时启动一次。';
  check(q, base, rule, '18:36 + (4 − 1) × 30分钟 = 20:06');
  check(q, base, rule.replace('音乐喷泉', '水幕'));
  check(q, base, rule.replace('启动', '关闭'));
  check(q, base, rule.replace('启动一次', '启动两次'));
  check(q, base, rule.replace('半小时', '零分钟'));
  check(q, base.replace('18:36', '23:40'), rule);
  check(
    q.replace('今天', '今晚'),
    base.replace('今天', '今晚').replace('18:36', '08:36'),
    rule.replace('今天', '今晚'),
  );
  check(q.replace('今天', '周末'), base.replace('今天', '周末'), rule.replace('今天', '周末'));
  for (const invalid of [
    '今天音乐喷泉每隔半小时启动一次？',
    '今天音乐喷泉每隔半小时启动一次，可能中断。',
  ])
    check(q, base, invalid);
});

test('a daily schedule still has only one cadence and a bounded hour', () => {
  const q = '明天海岛轮渡第3班几点出发？';
  const base = '明天海岛轮渡首班船上午九点二十出发。';
  const step = '明天海岛轮渡每二十五分钟一班。';
  check(q, base, step, '09:20 + (3 − 1) × 25分钟 = 10:10');
  check(q, base, step.replace('明天', '今天'));
  check(q, base, step.replace('每', '早晚每'));
  check(q, base.replace('上午', ''), step);
  check(q, base.replace('首班', '早班'), step);
  check(q, base.replace('出发', '到达'), step);
});

test('a contact detail or a conditional window cannot become evidence', () => {
  const q = '周一我和舒曼能连续视频聊天的时间，最长有多少分钟？';
  const a = '周一我只有下午两点到三点能打视频电话。';
  const b = '舒曼周一只有下午一点半到两点半能接视频电话。';
  for (const invalid of [
    b + '电话：12345678',
    b.replace('电话', '电话号码'),
    b.replace('只有', '如果'),
    b.replace('能', '不能'),
    b.replace('舒曼', '联系人舒曼'),
  ])
    check(q, a, invalid);
});
