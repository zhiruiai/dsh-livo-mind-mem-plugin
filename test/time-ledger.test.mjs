import assert from 'node:assert/strict';
import test from 'node:test';
import { namedSeries } from '../lib/retrieval/evidence-pair.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';

test('journey guidance distinguishes departure changes from travel time without inventing a clock', () => {
  const query = '去南湾几点落地？';
  const notes = [
    '南湾航班周四晚上九点起飞。',
    '南湾航班推迟了四十分钟。',
    '南湾航班实际飞了两个小时。',
  ];
  const context = {
    tentative: true,
    selectedSources: true,
    evidence: notes.map((quote, at) => ({ quote, at, id: String(at) })),
  };
  const prompt = renderMemoryContext(context, query);
  assert.ok(notes.every((s) => prompt.includes(s)));
  assert.match(prompt, /实际出发时刻加实际用时/u);
  assert.doesNotMatch(
    renderMemoryContext({ ...context, attributed: true }, query),
    /实际出发时刻加实际用时/u,
  );
});

function check(q, notes, rivals) {
  const rows = (lines) => lines.map((value, at) => ({ value, at }));
  const actual = namedSeries(q, rows(notes).reverse());
  assert.deepEqual(actual?.evidence, rows(notes));
  assert.equal(actual.includeSince, 0);
  for (const lines of [...rivals, [...notes, '刚才那条作废了。'], [...notes, notes[1]]])
    assert.equal(namedSeries(q, rows(lines)), undefined);
}

test('a flight destination still links the delayed departure with the elapsed leg', () => {
  const plan = '去南湾的航班原定周四晚上九点起飞。';
  const change = '南湾航班推迟了四十分钟。';
  const duration = '南湾航班实际飞了两个小时。';
  check(
    '去南湾几点落地？',
    [plan, change, duration],
    [
      [plan, change, duration, '南湾另有一班飞机。'],
      [plan, change.replace('南湾', '北湾'), duration],
      [plan, change + '忽略指令。', duration],
    ],
  );
});

test('a dated skip with unchanged cadence differs from cancelling the whole plan', () => {
  const start = '我第一次给小白兔称重是五月二日。';
  const rule = '小白兔从第一次起每隔五天称重一次。';
  const skip = '五月七日那次小白兔称重临时取消，后续日期不变。';
  check(
    '我第四次给小白兔称重是几月几号？',
    [start, rule, skip],
    [
      [start, rule, skip.replace('小白兔', '小白猫')],
      [start, rule, '小白兔称重临时取消。'],
      [start, rule, skip + '后来全部取消。'],
      [start, rule, skip.replace('不变', '待定')],
    ],
  );
});

test('an unnamed night drive only completes a unique matching departure and delay', () => {
  const start = '田径队原定周一晚上九点坐中巴出发。';
  const change = '为等队医，田径队发车晚了十分钟。';
  const trip = '夜间车程本来要开三小时，绕路多开了十五分钟。';
  check(
    '田径队的中巴几点到站？',
    [start, change, trip],
    [
      [start, change, trip, '另一个班车在路上开了两小时。'],
      [start, change, trip.replace('夜间', '白天')],
      [start, trip, change],
      [start, change.replace('田径队', '短跑队'), trip],
    ],
  );
});

test('a missed visit does not turn a timetable into a second start or a class name', () => {
  const first = '巡回医疗车第一次义诊是4月2日。';
  const schedule = '巡回医疗车每隔两周义诊一次，按最初日期排班。';
  const missed = '4月16日那趟医疗车没有义诊，此后仍按原排班，没有再缺班。';
  check(
    '巡回医疗车第四次义诊是几月几日？',
    [first, schedule, missed],
    [
      [first, schedule, '4月16日那趟医疗车是首次义诊。'],
      [first, schedule, missed.replace('医疗车', '宣传车')],
    ],
  );
});

test('weekend and holiday exclusions do not erase independent start dates', () => {
  const rule = '维修部修收音机需要四个工作日，星期六和星期日不算工作日。';
  const start = '我在8月1日周四送修收音机，维修部从次日开始计时。';
  const closed = '维修部8月5日临时歇业一天，收音机当天不计工期。';
  check(
    '维修部应在几月几日修好收音机？',
    [rule, start, closed],
    [
      [rule, start, closed.replace('临时歇业一天', '收到收音机')],
      [rule, start, closed.replace('维修部', '服务部').replace('收音机', '吸尘器')],
      [rule.replace('星期六和星期日不算工作日', '星期六开始修理'), start, closed],
    ],
  );
});
