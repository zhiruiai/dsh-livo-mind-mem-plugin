import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateEvidence } from '../lib/language/derived-answer.js';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';

const cooking = [
  '我煮汤的定时器是在18:35响的。',
  '定时器响的时候汤还没好，我又小火煮了整整二十五分钟才关火。',
  '我最后是几点关火的？',
  '19:00',
];
const revised = [
  '今晚的音乐会原定19:20开场。',
  '剧院刚发通知，今晚的音乐会要比原计划提前一刻钟开始。',
  '今晚音乐会调整到几点开场？',
  '19:05',
];
const visit = [
  '午饭后我去图书馆借书，进门的时候是13:12。',
  '我从图书馆出来看了眼表，已经14:03了。',
  '我这趟在图书馆一共待了多少分钟？',
  '51分钟',
];

const scope = { role: 'private', speaker: 'me', subject: 'me', audience: ['me'] };
async function check(t, text, lines, answer) {
  const records = lines.map((value, i) => ({ value, at: i + 1 }));
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  for (const { value, at } of records) {
    engine.write({ ...scope, text: value, at, id: String(at), captureEpisodes: 'conversation' });
  }
  const read = { ...scope, text, at: lines.length + 1 };
  const { result } = await selectMemory({ engine, read, mind: true, reasoner: false });
  const verify = (context) => verifyLinkedAnswer(engine, context, result.evidence, 'question');
  assert.equal(verify(read), answer ?? null);
  assert.equal(calculateEvidence(text, records)?.answer, answer);
  if (!answer) return;
  assert.equal(result.reason, 'linked_recall');
  assert.deepEqual(
    result.evidence.map((row) => row.text),
    lines,
  );
  assert.equal(verify({ ...read, audience: ['me', 'guest'] }), null);
}

for (const [a, b, q, answer] of [
  cooking,
  revised,
  visit,
  [
    '我炖排骨的计时器在中午十二点半响了。',
    '计时器响时排骨还没熟，我又炖了一刻钟才关火。',
    '我几点关火的？',
    '12:45',
  ],
  [
    '明天讲座原定上午九点开始。',
    '主办方通知，明天的讲座比原计划推迟半小时开始。',
    '明天的讲座改到几点开始？',
    '09:30',
  ],
  [
    '晚饭后我去体育馆打球，进门时是18:23。',
    '我从体育馆出来看了下手机，已经20:18了。',
    '我这次在体育馆待了多久？',
    '1小时55分钟',
  ],
]) {
  test(q, (t) => check(t, q, [a, b], answer));
}

for (const [reason, example, i, from, to] of [
  ['ambiguous clock', cooking, 0, '18:35', '六点半'],
  ['timer for another dish', cooking, 0, '汤', '粥'],
  ['a different signal', cooking, 1, '定时器', '闹钟'],
  ['a different action', cooking, 1, '煮了', '等了'],
  ['another person', cooking, 1, '我又', '家人又'],
  ['estimated extension', cooking, 1, '整整', '大概'],
  ['a pause', cooking, 1, '我又', '我暂停了一会儿又'],
  ['an implied overnight shift', cooking, 0, '18:35', '23:50'],
  ['a different event', revised, 1, '音乐会', '演唱会'],
  ['a different day', revised, 1, '今晚', '明晚'],
  ['an unrelated milestone', revised, 1, '开始', '入场'],
  ['the time of admission', revised, 0, '开场', '入场'],
  ['a tentative change', revised, 1, '提前', '可能提前'],
  ['wrong period', revised, 0, '19:20', '09:20'],
  ['another room', visit, 0, '图书馆', '图书馆东区'],
  ['another exit', visit, 1, '图书馆', '体育馆'],
  ['a later clock', visit, 1, '出来', '出来买完水后'],
  ['a different visitor', visit, 0, '我去', '同学去'],
]) {
  test('reject ' + reason, (t) => {
    const lines = example.slice(0, 2);
    lines[i] = lines[i].replace(from, to);
    return check(t, example[2], lines);
  });
}

test('a correction without repeating the event still invalidates the change', (t) =>
  check(t, revised[2], [...revised.slice(0, 2), '刚才的通知作废了。']));
