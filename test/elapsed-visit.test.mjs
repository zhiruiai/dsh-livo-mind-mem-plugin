import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';

const scope = { role: 'private', speaker: 'me', subject: 'me', audience: ['me'] };
async function check(t, text, lines, answer, dir) {
  const path = dir ? join(dir, 'memory.sqlite') : ':memory:';
  let engine = new MemoryEngine(path);
  t.after(() => {
    engine.close();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });
  for (const [i, value] of lines.entries()) {
    engine.write({
      ...scope,
      id: String(i),
      at: i + 1,
      text: value,
      captureEpisodes: 'conversation',
    });
    if (dir) {
      engine.close();
      engine = new MemoryEngine(path);
    }
  }
  const read = { ...scope, text, at: lines.length + 1 };
  const { result } = await selectMemory({ engine, read, mind: true, reasoner: false });
  const verify = (context) => verifyLinkedAnswer(engine, context, result.evidence, 'question');
  assert.equal(verify(read), answer);
  if (answer) {
    assert.equal(result.reason, 'linked_recall');
    assert.deepEqual(
      result.evidence.map((row) => row.text),
      lines,
    );
    assert.equal(verify({ ...read, audience: ['me', 'guest'] }), null);
  }
}

const arrival = '今天上午九点一刻，我走进了市图书馆。';
const departure = '我今天离开市图书馆时，看了眼手机，是中午十二点零五分。';
const visit = '我今天在市图书馆一共待了多久？';

test('measure one stay from two observations of the same place', async (t) => {
  await check(t, visit, [arrival, departure], '2小时50分钟');
});

test('each visit observation persists across separate sessions', async (t) => {
  await check(
    t,
    '昨天我在游泳馆总共待了多少分钟？',
    ['我昨天15:11进了游泳馆。', '昨天16:06，我离开了游泳馆。'],
    '55分钟',
    mkdtempSync(join(tmpdir(), 'elapsed-visit-')),
  );
});

test('attendance clocks may be reported in reverse order and requested in minutes', async (t) => {
  await check(
    t,
    '我在社区活动中心从签到到签退一共用了多少分钟？',
    ['我在社区活动中心签退的时间是16:28。', '我14:03在社区活动中心签到。'],
    '145分钟',
  );
});

test('time before a verb and an explicit next day can span midnight', async (t) => {
  await check(
    t,
    '我在自习室停留了几分钟？',
    ['我在23:49进入自习室。', '次日00:12，我从自习室出来。'],
    '23分钟',
  );
});

for (const [reason, end] of [
  ['different venue', departure.replace('市图书馆', '市图书馆东区')],
  ['another visitor', departure.replace('我', '小李')],
  ['intention', '今天我计划12:05离开市图书馆。'],
  ['negated action', '今天我12:05没有离开市图书馆。'],
  ['wrong day', departure.replace('今天', '昨天')],
  ['another entry', departure.replace('离开', '进入')],
  ['ambiguous clock', '今天我十二点离开市图书馆。'],
  ['competing clocks', '今天我12:05离开市图书馆，12:30到家。'],
  ['clock attached to a later action', '今天我离开市图书馆后，12:30到家。'],
  ['checkout without leaving', '今天我12:05在市图书馆签退。'],
  ['correction', [departure, '刚才说错了离开的时间。']],
]) {
  test('decline a stay with ' + reason, async (t) => {
    await check(t, visit, [arrival, ...[end].flat()], null);
  });
}
