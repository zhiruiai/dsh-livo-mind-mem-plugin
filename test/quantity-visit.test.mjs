import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { calculateEvidence } from '../lib/language/derived-answer.js';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';

const scope = { role: 'private', speaker: 'me', subject: 'me', audience: ['me'] };
const purchase = '上回我买了三包相纸，每包有十张。';
const used = '我拍完照片以后，从那批相纸里用了七张。';
const question = '我上回买的相纸还剩几张？';
async function check(t, text, lines, answer, reopen = false) {
  const records = lines.map((value, i) => ({ value, at: i + 1 }));
  const proof = calculateEvidence(text, records);
  const dir = reopen && mkdtempSync(join(tmpdir(), 'batch-quantity-'));
  const path = dir ? join(dir, 'memory.sqlite') : ':memory:';
  let engine = new MemoryEngine(path);
  t.after(() => {
    engine.close();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });
  for (const { value, at } of records) {
    engine.write({ ...scope, text: value, id: String(at), at, captureEpisodes: 'conversation' });
    if (reopen) {
      engine.close();
      engine = new MemoryEngine(path);
    }
  }
  const read = { ...scope, text, at: lines.length + 1 };
  const { result } = await selectMemory({ engine, read, mind: true, reasoner: false });
  const verify = (context) => verifyLinkedAnswer(engine, context, result.evidence, 'question');
  assert.equal(verify(read), answer ?? null);
  assert.equal(proof?.answer, answer);
  if (!answer) return;
  assert.equal(result.reason, 'linked_recall');
  assert.deepEqual(
    result.evidence.map((e) => e.text),
    lines,
  );
  assert.equal(verify({ ...read, audience: ['me', 'guest'] }), null);
  return proof;
}

test('a named batch can supply a deduction after a completed activity', async (t) => {
  const proof = await check(t, question, [purchase, used], '23张', true);
  assert.equal(proof.calculation, '3×10 − 7 = 23');
});

test('a completed task may precede the speaker and the named batch', async (t) => {
  await check(t, question, [purchase, '打印完材料后，我从那批相纸里用了六张。'], '24张');
});

test('the original explicitly issued quantity still binds its own recipient', async (t) => {
  await check(
    t,
    '我准备的徽章还剩多少枚？',
    ['我为活动准备了四盒徽章，每盒十枚。', '我给嘉宾发出了其中的十三枚徽章。'],
    '27枚',
  );
});

test('the last purchase accepts either word order and explicit repeated units', async (t) => {
  await check(
    t,
    '上次我买的铅笔现在还剩多少支？',
    ['我上回买了2盒铅笔，每盒装有12支铅笔。', '我从那批铅笔中用掉了9支铅笔。'],
    '15支',
  );
});

test('consumption of the entire named batch leaves zero', async (t) => {
  await check(
    t,
    '我买的胶棒还剩几支？',
    ['我买了两盒胶棒，每盒四支。', '我从这批胶棒里用了八支。'],
    '0支',
  );
});

for (const [reason, lines] of [
  ['another buyer', [purchase.replace('我', '朋友'), used]],
  ['another user', [purchase, used.replace('我', '小李')]],
  ['a change of subject', [purchase, used.replace('从', '朋友从')]],
  ['the product already consumed', [purchase, used.replace('拍完照片', '用完相纸')]],
  ['a soft denial', [purchase, used.replace('用了', '并没有用到')]],
  ['an estimate', [purchase, used.replace('用了', '好像用了')]],
  ['a plan', [purchase, used.replace('用了', '准备使用')]],
  ['a vague count', [purchase, used.replace('七张', '七八张')]],
  ['a vague package size', [purchase.replace('十张', '十来张'), used]],
  ['a different item', [purchase, used.replace('相纸', '彩纸')]],
  ['a different batch', [purchase, used.replace('那批', '另一批')]],
  ['a different unit', [purchase, used.replace('七张', '七包')]],
  ['excess usage', [purchase, used.replace('七张', '三十一张')]],
  ['no evidence of the last purchase', [purchase.replace('上回', ''), used]],
  ['a competing batch', ['我还有两包相纸。', purchase, used]],
  ['an extra outflow', [purchase, '后来还送给别人一张。', used]],
  ['a correction without the name', [purchase, used, '刚才说错了。']],
]) {
  test('decline a batch balance with ' + reason, async (t) => {
    await check(t, question, lines);
  });
}
