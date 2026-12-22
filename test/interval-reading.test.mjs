import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMemoryContext } from '../lib/answer/presentation.js';

function read(q, ...quotes) {
  const evidence = quotes.map((quote, i) => ({ id: String(i + 1), at: i + 1, quote }));
  const view = renderMemoryContext({ tentative: true, selectedSources: true, evidence }, q);
  for (const quote of quotes) assert.ok(view.includes(quote), view);
  return view;
}
const skip = (...args) => assert.doesNotMatch(read(...args), / = /u);

test('subtract the one identified interruption inside a single recorded interval', () => {
  const q = '扣除暂停时间，我实际整理藏书用了多少分钟？';
  const range = '我上午九点十分开始整理藏书，到上午十一点五分结束。';
  const stop = '中间我暂停了二十分钟。';
  assert.match(read(q, range, stop), /11:05 − 09:10 − 20分钟 = 95分钟/u);
  assert.match(
    read('扣掉休息，我实际练琴用了几分钟？', '我从13:45到15:00练琴。', '我练琴期间休息了一刻钟。'),
    /15:00 − 13:45 − 15分钟 = 60分钟/u,
  );
  for (const pause of [
    '中间我暂停了大约二十分钟。',
    '中间同事暂停了二十分钟。',
    '中间王薇暂停了二十分钟。',
    '中间我练琴暂停了二十分钟。',
    '我结束后又暂停了二十分钟。',
    '中间我暂停了二十分钟，又歇了十分钟。',
    '中间我没有暂停二十分钟。',
    '中间我暂停了两个小时。',
  ])
    skip(q, range, pause);
  skip('我整理藏书一共用了多少分钟？', range, stop);
  skip(q, '我09:10开始整理藏书，11:05开始练琴。', stop);
  skip(q, '我09:10开始整理藏书，10:00换了房间，11:05结束。', stop);
});

test('an explicit end and full duration allow reverse arithmetic for the same activity', () => {
  const q = '我几点开始练习书法的？';
  const end = '我下午四点三十分结束练习书法。';
  const full = '我练习书法一共用了一小时二十分钟。';
  assert.match(read(q, end, full), /16:30 − 80分钟 = 15:10/u);
  assert.match(read(q, full, end), /16:30 − 80分钟 = 15:10/u);
  assert.match(
    read('我几点开始录音？', '我在00:25结束了录音。', '这次录音总时长四十五分钟。'),
    /00:25 − 45分钟 = 前一天23:40/u,
  );
  for (const other of [
    '她练习书法一共用了一小时。',
    '王琪练习书法一共用了一小时。',
    '我练习绘画一共用了一小时。',
    '我练习书法总共需要一小时。',
    '我练习书法中间休息了二十分钟。',
    '我练习书法实际用了一小时，中间有中断。',
    '我练习书法大概花了一小时。',
    '我练习书法一共用了一小时，另加十分钟。',
  ])
    skip(q, end, other);
  skip(q, '王琪下午四点三十分结束练习书法。', full);
  skip(q, '我本来打算在下午四点三十分结束练习书法。', full);
  skip(q, '我下午四点三十分开始练习书法。', full);
});

test('the second clock and the requested activity have to refer to the same participant and task', () => {
  const q = '扣掉暂停，我整理相册用了几分钟？';
  const pause = '中途我暂停了十分钟。';
  skip(q, '我09:00开始整理相册，王林在10:15结束。', pause);
  skip(q, '我09:00开始整理相册，10:15结束了整理书架。', pause);
  skip(q, '我计划09:00开始整理相册，10:15结束。', pause);
  skip(q, '我09:00开始整理相册，10:15结束。', '中间我本来要暂停了十分钟。');
  skip('别人几点开始练习书法？', '我下午四点结束练习书法。', '我练习书法一共用了四十分钟。');
  skip('我几点开始练习书法？', '我下午四点结束练习绘画。', '我练习书法一共用了四十分钟。');
});

test('ordinary interruptions can have an explicit cause and the named day cannot conflict', () => {
  const q = '扣除暂停的时间，我实际加工木料用了几分钟？';
  const range = '我从下午两点十五到下午三点半加工木料。';
  assert.match(
    read(q, range, '这期间我因为接电话暂停了十分钟。'),
    /15:30 − 14:15 − 10分钟 = 65分钟/u,
  );
  skip(q, range, '这期间我因为接电话暂停了十分钟，后来又暂停了八分钟。');
  skip(q, '我从09:10到10:15加工木料。', '中间张宁暂停了十分钟。');
  skip('今天我几点开始研磨玻璃？', '我昨天16:30结束了研磨玻璃。', '我研磨玻璃一共用了半小时。');
  skip('我几点开始研磨玻璃？', '我16:30结束了研磨玻璃。', '我研磨玻璃一共用了半小时以上。');
});
