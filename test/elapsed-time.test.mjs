import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMemoryContext } from '../lib/answer/presentation.js';
import { calculateEvidence } from '../lib/language/derived-answer.js';

test('a duration question keeps time evidence and a physical length still needs a measurement', () => {
  const quote = '上次跑步持续了四十五分钟。';
  const data = {
    action: 'explicit',
    tentative: true,
    selectedSources: true,
    evidence: [{ quote, id: 'a', at: 1 }],
  };
  assert.match(renderMemoryContext(data, '上次跑步用了多长时间？'), /四十五分钟/u);
  assert.match(renderMemoryContext(data, '我的跳绳有多长？'), /长度或高度/u);
});

const result = (q, ...lines) =>
  calculateEvidence(
    q,
    lines.map((value, at) => ({ value, at })),
  );

test('elapsed time uses the named event, two distinct endpoints and an explicit day offset', () => {
  const depart = '我坐的那趟夜班火车是晚上十点四十分发车的，去车站时带了书。';
  const arrive = '这趟夜班火车次日早上六点十分到了终点。';
  const q = '这趟夜班火车从发车到终点一共用了多长时间？';
  assert.equal(result(q, depart, arrive)?.answer, '7小时30分钟');
  assert.equal(result(q.replace('多长时间', '多少分钟'), arrive, depart)?.answer, '450分钟');
  for (const wrong of [
    '次日早上六点十分',
    '第二天早上六点十分和八点',
    '第二天可能早上六点十分',
    '第三天早上六点十分',
  ]) {
    const bad =
      wrong === '次日早上六点十分'
        ? arrive.replace('次日', '')
        : arrive.replace('次日早上六点十分', wrong);
    assert.equal(result(q, depart, bad), undefined, bad);
  }
  assert.equal(result(q, depart, arrive.replace('夜班火车', '夜班汽车')), undefined);
  assert.equal(result(q, depart, arrive, '时间说错了。'), undefined);
});

test('destination and state of the journey must agree with the request', () => {
  const question = '这趟大巴从发车到终点用了多长时间？';
  const a = '大巴22:40发车。',
    b = '大巴次日06:10到终点。';
  for (const end of [
    '大巴次日06:10到家。',
    '大巴次日06:10到站。',
    '大巴次日06:10到终点，车次已停运。',
    '大巴次日06:10到终点，记录有误。',
    '大巴次日抵达终点前06:10。',
    '大巴次日06:10到终点，实际晚了半小时。',
  ])
    assert.equal(result(question, a, end), undefined, end);
  assert.equal(result(question, a, b)?.answer, '7小时30分钟');
  assert.equal(result(question.replace('发车', '起飞'), a, b), undefined);
});

test('same-day durations respect the requested units and are tied to one event', () => {
  const lines = ['我的读书会开始时间是19:15。', '读书会在晚上九点结束。'];
  const q = '这次读书会持续了多久？';
  assert.equal(result(q, ...lines)?.answer, '1小时45分钟');
  assert.equal(result(q.replace('多久', '几分钟'), ...lines)?.answer, '105分钟');
  for (const s of [
    '同事的读书会在晚上九点结束。',
    '读书会原定晚上九点结束。',
    '读书会在晚上九点开始。',
    '读书会在九点结束。',
    '读书会在晚上九点到站。',
    '读书会上午九点结束。',
    '读书会19:15结束。',
  ])
    assert.equal(result(q, lines[0], s), undefined, s);
});

test('clock evidence stays attached to the event even when the time is given first', () => {
  const q = '这场讲座从开始到结束用了多久？';
  for (const [a, b] of [
    ['下午两点一刻，讲座开始了。', '下午三点四十五分，讲座结束了。'],
    ['这场讲座的开始时间是14:15。', '这场讲座的结束时间为15:45。'],
    ['讲座14:15开始。', '讲座15:45结束。'],
  ])
    assert.equal(result(q, a, b)?.answer, '1小时30分钟', a);
  for (const a of [
    '下午两点一刻，另一场讲座开始了。',
    '下午两点一刻，讲座预定开始。',
    '下午两点一刻，朋友的讲座开始了。',
    '讲座14:15开始，后来临时推迟。',
    '讲座14:15开始，原先是下午一点。',
    '讲座2:15开始。',
  ])
    assert.equal(result(q, a, '讲座15:45结束。'), undefined, a);
});

test('dispersed clocks need a unique named activity and two complementary actions', () => {
  const q = '这次打印机连续运行了多久？';
  const on = '昨晚十点半，我在工作室启动了打印机。';
  const off = '今天早上六点，我关掉了打印机。';
  assert.equal(result(q, on, off)?.answer, '7小时30分钟');
  assert.equal(result(q, off, on)?.answer, '7小时30分钟');
  for (const other of [
    '今天早上六点，我关掉了空调。',
    '今天早上六点，同事关掉了打印机。',
    '今天早上六点，我关掉了打印机旁的电脑。',
    '今天早上六点，我打开了打印机。',
    '今天早上六点，我先关闭电脑，又打开了打印机。',
    '今天早上六点，我没有关闭打印机。',
    '今天早上六点，我关掉了打印机，中间暂停过。',
    '今天早上六点，我关掉了打印机，时间记错了。',
    '昨天早上六点，我关掉了打印机。',
  ])
    assert.equal(result(q, on, other), undefined, other);
});
test('a timestamp can precede or follow its statement, with storage actions in either order', () => {
  const q = '我的背包寄存了多少分钟？';
  const start = '今天我把背包存入柜子，凭条显示09:20。';
  const end = '今天11:05，我从柜子取出了背包。';
  assert.equal(result(q, end, start)?.answer, '105分钟');
  assert.equal(result(q, start, end, '不用算了。'), undefined);
  assert.equal(result(q, start, end.replace('背包', '手提包')), undefined);
});

test('a named storage site must be present in both records, even when the receipt comes last', () => {
  const q = '我今天在科技馆寄存相机一共存了多长时间？';
  const receipt = '我翻出科技馆的寄存单，上面记着我今天存入相机的时间是 09:10。';
  const pickup = '今天从科技馆的寄存处取出相机时，正好是下午一点整。';
  assert.equal(result(q, pickup, receipt)?.answer, '3小时50分钟');
  for (const bad of [
    pickup.replace('科技馆', '博物馆'),
    pickup.replace('今天', '昨天'),
    pickup.replace('取出', '存入'),
    pickup.replace('相机', '相机包'),
    pickup.replace('取出相机时', '取出相机后去吃饭时'),
  ])
    assert.equal(result(q, bad, receipt), undefined, bad);
});

test('a clock on another action or a different device cannot close an interval', () => {
  const q = '风扇从打开到关掉开了多久？';
  const start = '我打开风扇，凭条显示 15:30。';
  const end = '我关掉风扇时，钟上显示17:30。';
  assert.equal(result(q, start, end)?.answer, '2小时');
  for (const wrong of [
    '我关掉风扇，然后17:30出门。',
    '我关掉风扇后去吃饭时，钟上显示17:30。',
    '17:30我下班，我关掉风扇。',
    '17:30我下班回家才关掉风扇。',
    '我关掉客厅风扇，又关掉风扇，凭条显示17:30。',
    '我关掉风扇时，钟上显示17:30:35。',
    '我关掉风扇灯时，钟上显示17:30。',
    '我关掉风扇时，钟上显示17:30左右。',
  ])
    assert.equal(result(q, start, wrong), undefined, wrong);
});

test('wall-clock subtraction agrees with the calendar across midnight in both recall orders', () => {
  const start = Date.UTC(2026, 0, 1);
  const stamp = (ms) => new Date(ms).toISOString().slice(11, 16);
  for (const offset of [0, 1, 345, 720, 1337, 1439]) {
    for (const minutes of [1, 30, 59, 60, 61, 600, 1439]) {
      const from = start + offset * 60000;
      const end = from + minutes * 60000;
      const tomorrow = new Date(end).getUTCDate() === 2;
      const a = '这场演出' + stamp(from) + '开始。';
      const b = '这场演出' + (tomorrow ? '次日' : '') + stamp(end) + '结束。';
      const ask = (...lines) => result('这场演出从开始到结束用了多少分钟？', ...lines)?.answer;
      assert.equal(ask(a, b), minutes + '分钟');
      assert.equal(ask(b, a), minutes + '分钟');
      if (tomorrow) assert.equal(ask(a, b.replace('次日', '')), undefined);
    }
  }
});
