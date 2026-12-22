import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateEvidence } from '../lib/language/derived-answer.js';
import { elapsedPlan } from '../lib/language/elapsed-time.js';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';

const scope = { role: 'private', speaker: 'me', subject: 'me', audience: ['me'] };
const route = [
  '昨天晚上的夜班大巴是23:36从车站开出来的。',
  '大巴开了五十二分钟就到了我下车的服务区。',
  '这趟车到服务区时是凌晨几点几分？',
  '00:28',
];
const work = [
  '周日我从下午两点二十分开始练琴。',
  '我一直练到下午四点，期间有一刻钟在接水，接水时没练。',
  '这次不算接水，实际练琴多少分钟？',
  '85分钟',
];

test('the elapsed calculation can match a repeated interruption independently of visibility', () => {
  const [a, b, q] = work.map((s) => s.slice(0, -1).replaceAll('接水', '接电话'));
  assert.equal(elapsedPlan(q, [a, b])?.answer, work[3]);
});
const wait = [
  '今天我在银行取号，小票上印的时间是10:52。',
  '银行大厅的钟走得很准，等到11:27才终于叫到我，中间没离开。',
  '我取号后等了多少分钟才被叫到？',
  '35分钟',
];

async function check(t, text, lines, answer) {
  const rows = lines.map((value, i) => ({ value, at: i + 1 }));
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  for (const { value, at } of rows) {
    engine.write({ ...scope, text: value, at, id: String(at), captureEpisodes: 'conversation' });
  }
  const read = { ...scope, text, at: lines.length + 1 };
  const { result } = await selectMemory({ engine, read, mind: true, reasoner: false });
  const verify = (context) => verifyLinkedAnswer(engine, context, result.evidence, 'question');
  assert.equal(verify(read), answer ?? null);
  assert.equal(calculateEvidence(text, rows)?.answer, answer);
  if (!answer) return;
  assert.equal(result.reason, 'linked_recall');
  assert.deepEqual(
    result.evidence.map((e) => e.text),
    lines,
  );
  assert.equal(verify({ ...read, audience: ['me', 'guest'] }), null);
}

for (const [a, b, q, answer] of [
  route,
  work,
  wait,
  ['渡船15:57从码头开出。', '渡船开了半小时到了对岸。', '这趟船到对岸时是下午几点？', '16:27'],
  [
    '我从09:10开始写报告。',
    '我一直写到11:30，中间有半小时在开会，开会时没写。',
    '扣除开会，实际写报告多久？',
    '1小时50分钟',
  ],
  [
    '我在服务中心签到时是09:48。',
    '我在服务中心等到10:13才接待我，中途没离开。',
    '我签到后等了几分钟才被接待？',
    '25分钟',
  ],
])
  test(q, (t) => check(t, q, [a, b], answer));

for (const [reason, row, i, before, after] of [
  ['a different subject', route, 1, '大巴', '出租车'],
  ['a different destination', route, 1, '服务区', '休息站'],
  ['a mismatched period', route, 2, '凌晨', '下午'],
  ['an ambiguous start', route, 0, '23:36', '十一点'],
  ['a stop en route', route, 1, '就到了', '后又等了十分钟才到了'],
  ['a plan', route, 0, '是', '预计'],
  ['a different person', work, 1, '我', '同学'],
  ['a changed activity', work, 1, '练到', '画到'],
  ['an uncertain duration', work, 1, '一刻钟', '大概一刻钟'],
  ['an approximate count', work, 1, '一刻钟', '七八分钟'],
  ['a simultaneous action', work, 1, '没练', '继续练'],
  ['a second interruption', work, 1, '没练', '没练，还休息了一会儿'],
  ['a mismatched exclusion', work, 2, '接水', '喝水'],
  ['an implausibly long interruption', work, 1, '一刻钟', '两个小时'],
  ['a reversed clock', work, 1, '下午四点', '上午九点'],
  ['a different site', wait, 1, '银行', '医院'],
  ['a different person was called', wait, 1, '叫到我', '叫到朋友'],
  ['absence during the wait', wait, 1, '没离开', '离开过'],
  ['two clock readings', wait, 0, '10:52', '10:52或10:55'],
  ['a different starting action', wait, 0, '取号', '签到'],
])
  test('decline ' + reason, (t) => {
    const args = row.slice(0, 3);
    args[i] = args[i].replace(before, after);
    return check(t, args[2], args.slice(0, 2));
  });
