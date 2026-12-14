import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';
import { responseContext } from '../lib/harness/recall-context.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';

const owner = { speaker: 'owner', subject: 'owner', audience: ['owner'], role: 'work' };
const query = '现在陈列室正在装修，画册该送到哪里？';
const normal = '画册平时送到陈列室。';
const change = '如果陈列室装修，画册改送档案室。';

function setup(t) {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const add = (at, text) =>
    engine.write({ ...owner, text, id: 'm' + at, at, captureEpisodes: 'conversation' });
  const read = { ...owner, text: query, at: 100 };
  const ask = async (input = {}, options = {}) =>
    (
      await selectMemory({
        engine,
        read: { ...read, ...input },
        mind: true,
        reasoner: false,
        ...options,
      })
    ).result;
  return { engine, read, add, ask };
}

test('linked evidence must be jointly visible, uncut and unchanged through delivery', async (t) => {
  const { engine, read, add, ask } = setup(t);
  add(1, normal);
  add(2, change);
  for (let i = 3; i < 80; i++) add(i, '上周的读书笔记记录在第' + i + '页。');
  const result = await ask();
  assert.equal(result.reason, 'linked_recall');
  assert.deepEqual(
    result.evidence.map((e) => e.id),
    ['m2', 'm1'],
  );
  const checked = (evidence) => verifyLinkedAnswer(engine, read, evidence, 'q');
  assert.equal(checked(result.evidence), '档案室');
  assert.equal(checked(result.evidence.slice(0, 1)), null);
  for (const edit of [
    { id: 'other' },
    { text: '画册平时送到门口。' },
    { at: 3 },
    { sourceForm: 'excerpt' },
  ]) {
    assert.equal(checked([result.evidence[0], { ...result.evidence[1], ...edit }]), null);
  }
  const context = responseContext(result, null, new Set(), [], query);
  assert.equal(renderMemoryContext(context, query, 26), '');
  for (const scope of [
    { audience: ['owner', 'guest'] },
    { speaker: 'guest' },
    { role: 'other' },
    { asOf: 1 },
  ]) {
    assert.notEqual((await ask(scope)).reason, 'linked_recall');
  }
  for (const options of [
    { mind: false },
    { suppressHistory: true },
    { excludedKeys: new Set(['note']) },
    { semantic: { observationSearch: false } },
  ]) {
    assert.notEqual((await ask({}, options)).reason, 'linked_recall');
  }
  engine.forget({ ...owner, key: '*', at: 89, id: 'purge' });
  assert.equal(checked(result.evidence), null);
  assert.deepEqual((await ask()).evidence, []);
});

test('an action in another person’s clause cannot fill a gap for a named subject', async (t) => {
  const { add, ask } = setup(t);
  add(1, '陆然收藏的是邮票，周青借给我一本画册。');
  const text = '只看我之前说的，能确定周青收藏的是什么东西吗？';
  const result = await ask({ text });
  assert.equal(result.reason, 'different_owner');
  assert.deepEqual(result.evidence, []);
  const rendered = renderMemoryContext(responseContext(result, null, new Set(), [], text), text);
  assert.match(rendered, /不足/);
  assert.doesNotMatch(rendered, /邮票|陆然/);
  add(2, '周青收藏的是老唱片。');
  assert.notEqual((await ask({ text })).reason, 'different_owner');
});
