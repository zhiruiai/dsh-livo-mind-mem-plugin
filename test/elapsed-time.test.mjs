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
