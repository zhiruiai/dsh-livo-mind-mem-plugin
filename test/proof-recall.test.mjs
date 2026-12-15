import assert from 'node:assert/strict';
import test from 'node:test';
import { explicitFact } from '../lib/language/explicit-facts.js';
import { usageBalance } from '../lib/language/usage-balance.js';
import { MemoryEngine } from '../lib/memory/engine.js';
import { linkedRecall, verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';
import { consolidateEpisodes } from '../lib/memory/consolidation.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';

const rows = (...texts) => texts.map((value, i) => ({ value, at: i + 1 }));
const scope = { role: 'helper', speaker: 'owner', subject: 'owner', audience: ['owner'] };

test('first person personal facts preserve subject, scope, and uncertainty', () => {
  const q = '我住在哪个小区？';
  const first = '我住在青山小区，门口是地铁站。';
  const facts = rows(first, '我同事住在白水小区。', q);
  assert.equal(explicitFact(q, facts).answer, '青山小区');
  for (const x of [
    '我已经搬走了，还记得吗？',
    '我住在山水小区。',
    '我住在青山小区，这是假的，实际住在春晖小区。',
    '我上次说的住址作废了。',
  ]) {
    assert.equal(explicitFact(q, [...facts, ...rows(x)])?.answer, undefined);
  }
  assert.equal(explicitFact(q, rows('我住在花园小区，后来住在青山小区。'))?.answer, undefined);
  assert.equal(
    explicitFact(
      '我写小说用的笔名是什么？',
      rows('我从高中起就用笔名空舟写小说。', '我姐姐用笔名青河写小说。'),
    ).answer,
    '空舟',
  );
  assert.equal(
    explicitFact('我吃凉皮最爱放什么调料？', rows('我吃凉皮最爱放芝麻酱。', '小周吃凉皮最爱放醋。'))
      .answer,
    '芝麻酱',
  );
  assert.equal(
    explicitFact('我吃凉皮最爱放什么调料？', rows('我吃凉皮最常放蒜蓉。'))?.answer,
    undefined,
  );
});

test('event scope binds each responsibility to one complete clause', () => {
  const a = '第一次摄影课由陆婷带画板，马原带相机。';
  const b = '第二次摄影课由马原带画板，陆婷带相机。';
  const question = '第一次摄影课谁负责带相机？';
  assert.equal(explicitFact(question, rows(b, a)).answer, '马原');
  assert.equal(explicitFact('第二次摄影课时，马原负责带什么？', rows(a, b)).answer, '画板');
  assert.equal(explicitFact(question, rows(a, '第一次摄影课改由谢黎带相机。'))?.answer, undefined);
  assert.equal(explicitFact(question, rows(b))?.answer, undefined);
});

const rate = '运动卡的扣费规则，游泳每次扣两次，打球每次扣一次。';
const bill = '我的运动卡还有十次，今天我游泳两次和打球一次。';
const balance = '我的运动卡还剩几次？';
test('only a complete balance with compatible units can become a derived answer', () => {
  const p = usageBalance(balance, rows(rate, bill));
  assert.equal(p.answer, '5次');
  assert.equal(p.calculation, '10 − 2×2 − 1×1 = 5');
  assert.equal(usageBalance(balance, rows(rate, bill.replace('十次', '5次'))).answer, '0次');
  for (const inputs of [
    [rate],
    [bill, rate],
    [rate, bill, '后来又用了三次。'],
    ['朋友的' + rate, bill],
    [rate, bill.replace('运动', '家庭运动')],
    [rate.replace('扣一次', '扣一积分'), bill],
    [rate, bill.replace('十次', '三次')],
    [rate, bill.replace('游泳', '划船')],
    [rate, bill, '运动卡昨天充值了。'],
  ]) {
    assert.equal(usageBalance(balance, rows(...inputs)), undefined, inputs.join('|'));
  }
  const context = {
    reason: 'linked_recall',
    verifiedLink: { question: balance, answer: p.answer },
    evidence: p.evidence.map((e) => ({ at: e.at, quote: e.value })),
  };
  assert.match(renderMemoryContext(context, balance), /10 − 2×2 − 1×1 = 5/);
  context.verifiedLink.answer = '9次';
  assert.doesNotMatch(renderMemoryContext(context, balance), /9次|依据上述规则计算/);
});

function fixture(t) {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const start = new Date(2026, 4, 3, 22).getTime();
  const write = (value, i) =>
    engine.write({
      ...scope,
      text: value,
      at: start + i,
      id: 'e' + i,
      captureEpisodes: 'conversation',
      facts: [],
    });
  const ask = (text, offset = 100) => ({ ...scope, at: start + offset, text });
  return { engine, write, ask };
}

test('weather and card debits from yesterday cannot establish conditions today', (t) => {
  const { engine, write, ask } = fixture(t);
  write('我们合唱团的规矩是晴天在河畔排练，雨天改去会议厅。', 1);
  write('今天是合唱团排练日，外面一直在下雨。', 2);
  const q = '按规矩，今天合唱团该去哪里排练？';
  assert.equal(linkedRecall(engine, ask(q)).answer, '会议厅');
  assert.equal(linkedRecall(engine, ask(q, 4 * 3600000)), 'unavailable');
  write(rate, 3);
  write(bill, 4);
  const link = linkedRecall(engine, ask(balance));
  assert.equal(link.answer, '5次');
  const evidence = link.evidence.map((row) => ({ id: row.id, text: row.value, at: row.at }));
  assert.equal(verifyLinkedAnswer(engine, ask(balance), evidence, 'pending'), '5次');
  assert.equal(verifyLinkedAnswer(engine, ask(balance), evidence.slice(0, 1), 'pending'), null);
  assert.equal(verifyLinkedAnswer(engine, ask(balance, 4 * 3600000), evidence, 'pending'), null);
  assert.equal(
    verifyLinkedAnswer(
      engine,
      { ...ask(balance), audience: ['owner', 'guest'] },
      evidence,
      'pending',
    ),
    null,
  );
  write('后来又用了三次。', 5);
  assert.equal(verifyLinkedAnswer(engine, ask(balance), evidence, 'pending'), null);
});

test('an assignment provider is not consolidated as an attribute of the user', async (t) => {
  const { engine, write, ask } = fixture(t);
  write('俱乐部给我换到了308号储物柜。', 1);
  const result = await consolidateEpisodes({ engine, read: ask('我现在用的俱乐部储物柜是几号？') });
  assert.ok(!result.states.some((r) => r.cue === '俱乐部给我'));
});
