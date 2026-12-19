import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateEvidence } from '../lib/language/derived-answer.js';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';

const lamp = [
  '我打开书房台灯的时候，墙上的钟正好是晚上七点一刻。',
  '我关掉书房台灯的时候，看了眼手机，是晚上九点四十分。',
  '书房台灯从打开到关掉一共开了多少分钟？',
  '145分钟',
];
const shelf = [
  '我开始整理书架时看了一眼表，是上午九点半。',
  '我整理完书架的时候，手机上显示的是上午十一点零五分。',
  '我整理书架一共用了多久？',
  '1小时35分钟',
];
const bag = [
  '我寄存行李的时候，手机上显示的是14:08。',
  '我取回行李时看了下时间，已经是16:53了。',
  '行李从寄存到取回一共用了多少分钟？',
  '165分钟',
];
const humidifier = [
  '我打开加湿器的时候看了眼表，晚上十点半。',
  '我关掉加湿器时，看了眼时间，已经是第二天早上六点一刻了。',
  '加湿器从打开到关掉一共开了多久？',
  '7小时45分钟',
];
const shift = [
  '这次夜班开始时，墙上的钟显示的是23:40。',
  '这次夜班结束的时候，我看了下手机，已经是次日06:25了。',
  '这次夜班从开始到结束一共多少分钟？',
  '405分钟',
];
const rehearsal = [
  '这场排练开始的时候，我特意看了眼表，是下午一点半。',
  '这场排练结束时，我看了下时间，正好是下午三点。',
  '这场排练一共持续了多久？',
  '1小时30分钟',
];

const scope = { role: 'private', speaker: 'me', subject: 'me', audience: ['me'] };
async function check(t, question, lines, expected) {
  const records = lines.map((value, i) => ({ at: i + 1, value }));
  const proof = calculateEvidence(question, records);
  assert.equal(proof?.answer, expected);
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  for (const { value, at } of records) {
    engine.write({ ...scope, at, id: String(at), text: value, captureEpisodes: 'conversation' });
  }
  const read = { ...scope, text: question, at: records.length + 1 };
  const { result } = await selectMemory({ engine, read, mind: true, reasoner: false });
  const verify = (context) => verifyLinkedAnswer(engine, context, result.evidence, 'question');
  if (!expected) {
    assert.equal(verify(read), null);
    return;
  }
  assert.equal(result.reason, 'linked_recall');
  assert.deepEqual(
    result.evidence.map((e) => e.text),
    lines,
  );
  assert.equal(verify(read), expected);
  assert.equal(verify({ ...read, audience: ['me', 'guest'] }), null);
}

for (const [start, finish, question, answer] of [lamp, shelf, bag, humidifier, shift, rehearsal]) {
  test('elapsed time from two spoken observations — ' + question, async (t) => {
    await check(t, question, [start, finish], answer);
  });
}

for (const [reason, example, replacement] of [
  ['different object', lamp, lamp[1].replace('书房', '卧室')],
  ['two starts', lamp, lamp[1].replace('关掉', '打开')],
  ['uncertain time', lamp, lamp[1].replace('是晚上', '大概是晚上')],
  ['different owner', shelf, shelf[1].replace('我', '同事')],
  ['time of a later action', shelf, '我整理完书架后又去买菜，到家时已经上午十一点零五分了。'],
  ['different item', bag, bag[1].replace('行李', '自行车')],
  ['intended collection', bag, '我计划16:53取回行李。'],
  ['overnight without a day marker', humidifier, humidifier[1].replace('第二天', '')],
  ['wrong day offset', shift, shift[1].replace('次日', '第三天')],
  ['two readings', rehearsal, rehearsal[1].replace('下午三点', '下午三点或下午四点')],
  ['before the event ended', rehearsal, rehearsal[1].replace('结束时', '结束前')],
  ['withdrawn evidence', rehearsal, [rehearsal[1], '刚才的结束时间记错了。']],
]) {
  test('decline elapsed time with ' + reason, async (t) => {
    await check(t, example[2], [example[0], ...[replacement].flat()], undefined);
  });
}
