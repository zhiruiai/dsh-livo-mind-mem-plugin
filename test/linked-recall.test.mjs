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

test('a relevant private cue vetoes a linked answer without exposing the cue', async (t) => {
  const { engine, read, add, ask } = setup(t);
  add(1, normal);
  add(2, change);
  const initial = await ask();
  assert.equal(verifyLinkedAnswer(engine, read, initial.evidence, 'q'), '档案室');
  add(3, '当我说「画册」时，请先列要点。');
  assert.deepEqual(
    engine.listObservations(read).map((row) => row.id),
    ['m2', 'm1'],
  );
  assert.equal(verifyLinkedAnswer(engine, read, initial.evidence, 'q'), null);
  assert.deepEqual((await ask()).evidence, []);
});

test('an oversized set of related rows prevents an incomplete linked answer', async (t) => {
  const { engine, read, add, ask } = setup(t);
  add(1, normal);
  add(2, change);
  const initial = await ask();
  assert.equal(initial.reason, 'linked_recall');
  for (let i = 3; i <= 70; ++i) add(i, '我在画册的第' + i + '页看到了水彩画。');
  assert.equal(engine.completeLookupSources(read, { anchors: ['画册', '陈列室'] }), null);
  assert.equal(verifyLinkedAnswer(engine, read, initial.evidence, 'q'), null);
  assert.deepEqual((await ask()).evidence, []);
});

test('meeting, custody and filing answers require both original observations on recheck', async (t) => {
  const { engine, read, add, ask } = setup(t);
  let at = 0;
  for (const [a, b, text, expected] of [
    [
      '合唱队，剧场开放时在西厅碰头。',
      '只有剧场停电时，合唱队才改在南门碰头。',
      '今天剧场开放，剧场没停电，合唱队在哪里集合？',
      '西厅',
    ],
    [
      '阅读社活动时，顾泠保管印章，张雨管相册。',
      '从本月起印章交给了余枫，相册还归张雨管。',
      '我今天要去阅读社，印章现在找谁领？',
      '余枫',
    ],
    [
      '展厅的工具按标签归位，绿标放在木箱，蓝标收进铁柜。',
      '我给画笔贴了绿标，给钢笔贴了蓝标。',
      '按展厅的规则，画笔放哪？',
      '木箱',
    ],
  ]) {
    add(++at, a);
    add(++at, b);
    const result = await ask({ text });
    assert.equal(result.reason, 'linked_recall', text);
    assert.equal(result.evidence.length, 2);
    assert.equal(verifyLinkedAnswer(engine, { ...read, text }, result.evidence, 'q'), expected);
    assert.equal(
      verifyLinkedAnswer(engine, { ...read, text }, result.evidence.slice(1), 'q'),
      null,
    );
    if (expected === '木箱') {
      add(++at, '我给画笔改贴了蓝标。');
      assert.equal(verifyLinkedAnswer(engine, { ...read, text }, result.evidence, 'q'), null);
      assert.equal(
        verifyLinkedAnswer(engine, { ...read, text }, (await ask({ text })).evidence, 'q'),
        '铁柜',
      );
    }
  }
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
