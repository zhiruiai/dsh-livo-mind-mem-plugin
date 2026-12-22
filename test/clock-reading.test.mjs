import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMemoryContext } from '../lib/answer/presentation.js';

function reader(query, ...quotes) {
  const evidence = quotes.map((quote, i) => ({ id: String(i + 1), at: i + 1, quote }));
  const text = renderMemoryContext({ tentative: true, selectedSources: true, evidence }, query);
  for (const quote of quotes) assert.ok(text.includes(quote), text);
  return text;
}
function withoutMath(...args) {
  assert.doesNotMatch(reader(...args), / = /u);
}

test('only dated clock pairs span midnight, retaining the original utterances', () => {
  const q = '那次网络维护持续了多少分钟？';
  const first = '昨天夜里网络维护从23:41开始。';
  assert.match(reader(q, first, '今天凌晨零点零九分网络维护结束。'), /次日00:09 − 23:41 = 28分钟/u);
  withoutMath(q, '网络维护从23:41开始。', '网络维护在00:09结束。');
  withoutMath(q, '我昨天早上九点开始网络维护。', '我今天上午十点结束网络维护。');
  withoutMath(q, '网络维护上午九点开始。', '下午10:13网络维护结束。');
});

test('spoken and digital points use the same period and compound duration parser', () => {
  const q = '剪辑课几点结束？';
  assert.match(
    reader(q, '剪辑课在下午两点一刻开始。', '剪辑课持续一小时零五分。'),
    /14:15 \+ 65分钟 = 15:20/u,
  );
  assert.match(
    reader(q, '剪辑课在上午准时于9:20开始。', '剪辑课的时长是一小时半。'),
    /09:20 \+ 90分钟 = 10:50/u,
  );
  assert.match(
    reader(q, '剪辑课在二十三时四十分开始。', '剪辑课持续三刻钟。'),
    /23:40 \+ 45分钟 = 次日00:25/u,
  );
  for (const start of ['九点', '09:90', '08:34:10', '约上午九点', '上午14:02', '09:20或09:45']) {
    withoutMath(q, '剪辑课在' + start + '开始。', '剪辑课持续半小时。');
  }
});

test('time hints abstain on a conflicting actor, event, date or uncertain operand', () => {
  const q = '插花课几点结束？';
  const start = '插花课上午九点开始。';
  for (const offset of [
    '绘画课持续了三十分钟。',
    '小任的插花课持续了三十分钟。',
    '插花课持续大概三十分钟。',
    '插花课持续九十到一百分钟。',
    '插花课持续十几分钟。',
    '插花课持续一小时多。',
    '插花课持续1.5小时。',
    '插花课持续十分钟三十秒。',
  ]) {
    withoutMath(q, start, offset);
  }
  withoutMath('我整理图纸用了几分钟？', '我九点零五分开始整理图纸。', '我10:45整理完图纸。');
  withoutMath('摄影课上了几分钟？', '摄影课上午九点开始。', '培训会上午十点结束。');
  withoutMath('我在书店待了多少分钟？', '我上午九点到书店。', '他上午十点离开书店。');
  withoutMath('我整理图纸用了几分钟？', '我周五09:40开始整理图纸。', '我周六10:45整理完图纸。');
  withoutMath('我整理图纸用了几分钟？', '我09:40开始整理图纸。', '我10:45又开始整理图纸。');
});

test('sequential stages use each explicit duration once and only for the requested endpoint', () => {
  const start = '我在晚上十一点四十五分把陶坯放进窑炉。';
  const stages = '陶坯要烧制四十分钟，取出后再冷却一刻钟才算制作好。';
  assert.match(reader('陶坯几点制作好？', start, stages), /23:45 \+ 40分钟 \+ 15分钟 = 次日00:40/u);
  assert.match(
    reader(
      '我几点收好图纸的？',
      '我在下午三点开始描线。',
      '我从那时连续描了二十分钟，描完又检查了十分钟才收好图纸。',
    ),
    /15:00 \+ 20分钟 \+ 10分钟 = 15:30/u,
  );
  withoutMath('陶坯几点取出的？', start, stages);
  withoutMath(
    '陶坯几点制作好？',
    start,
    '陶坯要烧制四十分钟，同时冷却另一件陶坯十五分钟才算制作好。',
  );
  withoutMath('陶坯几点制作好？', start, '陶坯总计烧制四十分钟，最后十五分钟调温才算制作好。');
  withoutMath(
    '陶坯几点制作好？',
    start,
    '陶坯要烧制四十分钟，另一个陶坯接着烧制十五分钟才算制作好。',
  );
});

test('subtract both travel and an explicit arrival margin when working back from a deadline', () => {
  const at = '我明早参加合唱排练，集合时间是早上七点一刻。';
  const route = '从公寓骑车过去要三十五分钟，我想比集合时间早到一刻钟。';
  assert.match(reader('我应该几点从公寓出发？', at, route), /07:15 − 35分钟 − 15分钟 = 06:25/u);
  withoutMath('我应该几点从车站出发？', at, route);
  withoutMath(
    '我应该几点从公寓出发？',
    at,
    '从公寓骑车过去要三十五分钟，我想比开演时间早到一刻钟。',
  );
  withoutMath(
    '我应该几点从公寓出发？',
    at,
    '从公寓骑车过去要三十五分钟，其中已经预留了提前到达的十分钟。',
  );
  withoutMath('我应该几点从公寓出发？', at, '从公寓骑车过去要三十五分钟，集合时间又推迟十分钟。');
});

test('a single named interruption counts only when actually excluded and anchored', () => {
  const start = '我中午十二点十分开始校对书稿。';
  const end = '下午两点校对完书稿，中间我花了十五分钟喝茶，其余时间都在校对。';
  assert.match(
    reader('扣掉喝茶，我实际校对书稿用了多少分钟？', start, end),
    /14:00 − 12:10 − 15分钟 = 95分钟/u,
  );
  withoutMath('扣掉通话，我实际校对书稿用了多少分钟？', start, end);
  withoutMath('校对书稿用了多少分钟？', start, end);
  withoutMath(
    '扣除喝茶，校对书稿用了多少分钟？',
    start,
    '下午两点校对完书稿，然后我花了十五分钟喝茶。',
  );
  withoutMath(
    '扣除喝茶，校对书稿用了多少分钟？',
    start,
    '下午两点校对完书稿，中间我一边喝茶一边校对了十五分钟。',
  );
});

test('explicit continuity does not erase a negated endpoint or an uncertain extension', () => {
  const q = '服务器停止运行了多少分钟？';
  const start = '昨晚服务器在23:36停止运行。';
  assert.match(
    reader(q, start, '今天凌晨零点十二分服务器恢复运行，中间一直没开机。'),
    /次日00:12 − 23:36 = 36分钟/u,
  );
  withoutMath(q, start, '今天凌晨零点十二分服务器没有恢复运行。');
  const exit = '练习室的预约几点自动结束？';
  const entry = '我在下午两点四十打开了练习室的门。';
  assert.match(
    reader(exit, entry, '练习室每次能用四十五分钟，到时自动结束预约，没有续时。'),
    /14:40 \+ 45分钟 = 15:25/u,
  );
  withoutMath(exit, entry, '练习室能用四十五分钟，预约提前结束了。');
  withoutMath(exit, entry, '练习室每次能用四十五分钟，我又续时了。');
  withoutMath(exit, entry, '练习室每次能用四十五分钟，有时可以延长。');
});

test('an offset needs a compatible endpoint and cannot borrow a time from someone else', () => {
  const base = '制图课原定上午十一点二十开始。';
  assert.match(
    reader('制图课调整到几点开始？', base, '制图课现在推迟了一刻钟。'),
    /11:20 \+ 15分钟 = 11:35/u,
  );
  assert.match(
    reader('制图课调整到几点开始？', base, '制图课提前二十分钟开始。'),
    /11:20 − 20分钟 = 11:00/u,
  );
  withoutMath('制图课几点结束？', base, '制图课提前二十分钟开始。');
  withoutMath('制图课几点开始？', base, '制图课延长二十分钟。');
  withoutMath('制图课几点结束？', base, '制图课结束时间需要确认，可能持续两个小时。');
  withoutMath('制图课几点结束？', '周二上午九点开始制图课。', '周三的制图课持续一小时。');
  withoutMath('制图课几点结束？', '昨天上午九点开始制图课。', '今天的制图课持续一小时。');
  withoutMath('制图课几点结束？', '王悦：我上午九点开始制图课。', '李桥：制图课持续一小时。');
  withoutMath('制图课几点结束？', '我上午九点开始制图课。', '李桥的制图课持续一小时。');
  withoutMath('制图课几点结束？', base, '制图课持续20到40分钟。');
  withoutMath('制图课几点结束？', base, '制图课持续了一小时又五十秒。');
});

test('shared topic fragments cannot merge different event labels, participants or two end times', () => {
  withoutMath(
    '我的甲项目演示持续多少分钟？',
    '甲项目演示上午九点开始。',
    '乙项目演示上午十点结束。',
  );
  withoutMath('我校对书稿用了多少分钟？', '我上午九点开始校对书稿。', '王莉上午十点校对完了书稿。');
  withoutMath('我的英语课持续了多少分钟？', '我上午九点结束英语课。', '我上午十点结束英语课。');
  withoutMath('小提琴课几点结束？', '小提琴课在下午两点开始。', '大提琴课持续一小时。');
  withoutMath(
    '我校对书稿用了几分钟？',
    '我今天上午九点开始校对书稿。',
    '我昨天上午十点校对完了书稿。',
  );
  assert.match(
    reader('我在书店里待了多少分钟？', '我上午九点进入书店。', '我下午两点离开书店。'),
    /14:00 − 09:00 = 300分钟/u,
  );
});
