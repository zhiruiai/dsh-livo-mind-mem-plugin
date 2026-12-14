import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { responseContext } from '../lib/harness/recall-context.js';
import { directMemoryAnswer } from '../lib/answer/answer-check.js';
import { attributedEvidence } from '../lib/language/attributed-claims.js';

const scope = { speaker: 'a', subject: 'a', audience: ['a'], role: 'team' };
const policy = '借出的相机由当天的领队收回。';
const roster = '春游那天的领队是江舟。';
const question = '春游后相机还给谁？';

test('a scoped duty and a named event roster stay together without an online selector', async (t) => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const add = (at, text) =>
    engine.write({
      ...scope,
      at,
      text,
      id: 'r' + at,
      captureEpisodes: 'conversation',
    });
  const ask = async (changes = {}) => {
    const { result, plan } = await selectMemory({
      engine,
      read: { ...scope, at: 12, text: question, ...changes },
      mind: true,
      reasoner: false,
      provider: 'local',
      model: 'local',
      llm: { async *stream() {} },
    });
    const context = responseContext(result, plan, new Set(), [], question);
    return { result, answer: directMemoryAnswer(question, context) };
  };
  add(1, policy);
  add(2, '秋游那天的领队是柳泉。');
  add(3, '春游那天的向导是叶林。');
  add(4, roster);
  const { result, answer } = await ask();
  assert.deepEqual(
    result.evidence.map((e) => e.id),
    ['r1', 'r4'],
  );
  assert.equal(answer, '江舟');
  for (const changes of [
    { asOf: 3 },
    { audience: ['a', 'b'] },
    { role: 'other' },
    { subject: 'other' },
  ])
    assert.notEqual((await ask(changes)).answer, '江舟');
  add(5, '春游那天的领队换人了。');
  assert.equal((await ask()).result.action, 'clarify');
  assert.equal((await ask({ asOf: 4 })).answer, '江舟');
  engine.forget({ ...scope, at: 9, id: 'purge', key: '*' });
  assert.deepEqual((await ask()).result.evidence, []);
});

test('never join competing, quoted, conditional or unrelated assignments', () => {
  const answer = (q, ...quotes) =>
    attributedEvidence(
      q,
      quotes.map((value, at) => ({ value, at, id: String(at) })),
    )[0]?.answer;
  assert.equal(
    answer(
      '花展结束后，胸牌应该交给谁？',
      '胸牌由当日的协调员回收。',
      '花展当天的协调员是齐越，主持人是林霖。',
    ),
    '齐越',
  );
  for (const other of [
    '春游那天的领队是安琦。',
    '相机由当天的管理员回收。',
    '春游那天的领队已经不是江舟了。',
    '相机归还安排已取消。',
  ])
    assert.equal(answer(question, policy, roster, other), undefined);
  for (const line of [
    '如果春游那天的领队是江舟。',
    '听说春游那天的领队是江舟。',
    '春游那天的领队是江舟吗？',
    '春游那天的领队是她。',
    '春游那天的领队是江舟或谢宁。',
  ])
    assert.equal(answer(question, policy, line), undefined);
  for (const q of [
    '春游后水下相机还给谁？',
    '春游后相机借给谁？',
    '春游后相机还给谁？请帮忙转交。',
    '假如春游后相机还给谁？',
  ])
    assert.equal(answer(q, policy, roster), undefined);
});
