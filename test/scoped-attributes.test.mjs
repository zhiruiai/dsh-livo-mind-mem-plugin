import assert from 'node:assert/strict';
import test from 'node:test';
import { scopedAttribute } from '../lib/language/scoped-attributes.js';
import { MemoryEngine } from '../lib/memory/engine.js';
import { verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';
import { selectMemory } from '../lib/retrieval/selection.js';

const resolve = (q, ...rows) =>
  scopedAttribute(
    q,
    rows.map((value) => ({ value })),
  )?.answer;
const names = '我给第二台相机取名叫“游云”，朋友给他的相机起名叫“小花”。';
const named = '我给第二台相机取了什么名字？';
test('a structured name and its original statement yield the same concise answer', async (t) => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const scope = { role: 'assistant', speaker: 'owner', subject: 'owner', audience: ['owner'] };
  const write = (text, at) =>
    engine.write({ ...scope, id: 'w' + at, at, text, captureEpisodes: 'conversation' });
  write('我给第二台相机取名叫“游云”。', 1);
  write('我给第一台相机取名叫“晚秋”。', 2);
  const read = { ...scope, text: named, at: 3 };
  const local = engine.recall(read);
  assert.equal(local.grounding, 'direct');
  const resolve = async (read) =>
    (await selectMemory({ engine, read, mind: true, reasoner: false })).result;
  const answer = await resolve(read);
  assert.equal(answer.reason, 'linked_recall');
  assert.equal(verifyLinkedAnswer(engine, read, answer.evidence, 'q'), '游云');
  assert.notEqual(
    (await resolve({ ...read, audience: ['owner', 'visitor'] })).reason,
    'linked_recall',
  );
  write('我给第二台相机改名了。', 4);
  assert.notEqual((await resolve({ ...read, at: 5 })).reason, 'linked_recall');
});
test('names stay attached to a particular item, even across repeated questions', () => {
  assert.equal(resolve(named, names, named), '游云');
  for (const other of [
    '我给第二台相机取名叫“夜风”。',
    '第二台相机的名字改了。',
    '我给第二台相机改名了。',
  ])
    assert.equal(resolve(named, names, other), undefined);
  for (const wrong of [
    '我给第一台相机取名叫“夜光”。',
    '我给第二台相机取名叫“删除”。',
    '假设我给第二台相机取名叫“旧梦”。',
    '“我给第二台相机取名叫夜光”。',
    names + '前面说错了。',
  ])
    assert.equal(resolve(named, wrong), undefined);
});

test('distinguish the person addressing me from the person addressed', () => {
  const ask = '我姥爷一直怎么称呼我？';
  const me = '我爸爸叫我“山山”，家里只有我姥爷一直叫我“阿松”。';
  const other = '我姥爷叫我弟弟“小树”。';
  assert.equal(resolve(ask, me), '阿松');
  assert.equal(resolve(ask, me.replace('爸爸叫', '爸爸以前叫')), '阿松');
  assert.equal(resolve('我姥爷叫我什么？', '我姥爷以前叫我“阿松”。'), undefined);
  assert.equal(resolve(ask, other), undefined);
  assert.equal(resolve(ask, '我姥爷叫我“阿松”。'), undefined);
  assert.equal(resolve(ask, '我姥爷一直叫我“阿松”，不过现在不再这么叫了。'), undefined);
});

test('bind role and responsibility to the exact title or workplace', () => {
  const cast = ['我在戏社演《落雪》里的医生，演老师的是郑南。', '我在《春归》中扮演厨师。'];
  assert.equal(resolve('我在《落雪》里演什么角色？', ...cast), '医生');
  assert.equal(resolve('我在《春归》中扮演谁？', ...cast), '厨师');
  assert.equal(resolve('我在《秋来》中扮演谁？', ...cast), undefined);
  const work = '我在街道的服务站做志愿者，负责分发报纸。小林负责分发传单。';
  assert.equal(resolve('我在服务站负责分发什么？', work), '报纸');
  assert.equal(resolve('我在图书馆负责分发什么？', work), undefined);
  assert.equal(resolve('我在服务站负责分发什么？', work, '我已经不再负责分发。'), undefined);
});

test('a verified attribute still requires the original authorized, unchanged observation', async (t) => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const scope = { role: 'assistant', speaker: 'x', subject: 'x', audience: ['x'] };
  engine.write({ ...scope, id: 'n', text: names, at: 1, captureEpisodes: 'conversation' });
  const read = { ...scope, text: named, at: 2 };
  const { result } = await selectMemory({ engine, read, mind: true, reasoner: false });
  assert.equal(result.reason, 'linked_recall');
  assert.equal(verifyLinkedAnswer(engine, read, result.evidence, 'q'), '游云');
  assert.equal(
    verifyLinkedAnswer(engine, { ...read, audience: ['x', 'y'] }, result.evidence, 'q'),
    null,
  );
  engine.write({
    ...scope,
    id: 'r',
    text: '第二台相机的名字改了。',
    at: 3,
    captureEpisodes: 'conversation',
  });
  assert.equal(verifyLinkedAnswer(engine, { ...read, at: 4 }, result.evidence, 'q'), null);
});
