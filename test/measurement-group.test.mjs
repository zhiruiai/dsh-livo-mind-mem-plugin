import assert from 'node:assert/strict';
import test from 'node:test';
import { responseContext } from '../lib/harness/recall-context.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';
import { measurementGroup } from '../lib/retrieval/evidence-pair.js';
import { MemoryEngine } from '../lib/memory/engine.js';
import { linkedRecall, verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';

test('a shared measure keeps all operands, but never another week, person or shift', () => {
  const q = '我周二上午骑行一共几公里？';
  const rows = ['周二上午骑行了2公里。', '周二上午又骑行了3公里。', '周二上午骑行了10公里。'];
  assert.deepEqual(measurementGroup(q, [...rows, '上周二上午骑行了9公里。']), [0, 1, 2]);
  for (const extra of [
    '周二下午骑行了10公里。',
    '朋友周二上午骑行了10公里。',
    '她周二上午骑行了10公里。',
    '另一个人周二上午骑行了10公里。',
    '去年我周二上午骑行了10公里。',
    '周二上午骑行计划取消了。',
    rows[0],
  ])
    assert.equal(measurementGroup(q, [...rows.slice(0, 2), extra]), undefined, extra);
  assert.equal(
    measurementGroup(q, [...rows, '周二上午骑行了5公里。', '周二上午骑行了6公里。']),
    undefined,
  );
  assert.equal(measurementGroup(q, [...rows, '周二上午骑行里程记错了。']), undefined);
});

test('a long history rechecks the full schedule before and after correction', () => {
  const engine = new MemoryEngine(':memory:');
  const scope = { role: 'assistant', subject: 'owner', speaker: 'owner', audience: ['owner'] };
  const now = new Date(2026, 7, 11, 12).getTime();
  let i = 0;
  function add(text) {
    const m = { ...scope, text, id: 's' + i, at: now - 100 + i++ };
    engine.write({ ...m, captureEpisodes: 'conversation', facts: engine.extractFacts(m) });
  }
  try {
    add('周二绘画课原定09:10开课。');
    for (let j = 1; j <= 85; j++) add('第' + j + '箱果汁存放在东楼。');
    add('周二绘画课比原计划推迟半小时开课。');
    add('周二绘画课持续一小时。');
    const read = { ...scope, text: '周二绘画课几点下课？', at: now };
    assert(engine.listObservations(read).length > 64);
    assert.equal(linkedRecall(engine, read)?.answer, '10:40');
    assert.equal(linkedRecall(engine, { ...read, audience: ['owner', 'guest'] }), undefined);
    const evidence = () =>
      linkedRecall(engine, read)?.evidence?.map(({ id, at, value }) => ({ id, at, text: value }));
    const old = evidence();
    add('最终只上了30分钟。');
    const revised = evidence();
    assert.equal(revised?.length, 4);
    const context = responseContext(
      { reason: 'linked_recall', action: 'explicit', tentative: true, evidence: revised },
      null,
    );
    context.verifiedLink = { question: read.text, answer: '10:10' };
    const rendered = renderMemoryContext(context, read.text);
    assert(
      revised.every((r) => rendered.includes(r.text)),
      rendered,
    );
    assert.match(rendered, /09:10 \+ 30分钟 \+ 30分钟 = 10:10/u);
    assert.equal(renderMemoryContext(context, read.text, 30), '');
    assert.equal(verifyLinkedAnswer(engine, read, old, 'q'), null);
    assert.equal(verifyLinkedAnswer(engine, read, revised, 'q'), '10:10');
    assert.equal(
      linkedRecall(engine, { ...read, text: '周二绘画课什么时候下课？' })?.answer,
      '10:10',
    );
    for (const entry of revised) {
      const edited = revised.map((e) => (e === entry ? { ...e, text: e.text + '。' } : e));
      assert.equal(verifyLinkedAnswer(engine, read, edited, 'q'), null);
    }
    assert.equal(
      verifyLinkedAnswer(engine, { ...read, audience: ['owner', 'guest'] }, revised, 'q'),
      null,
    );
    add('这节课不上了。');
    assert.equal(verifyLinkedAnswer(engine, read, revised, 'q'), null);
    assert.equal(linkedRecall(engine, read)?.answer, undefined);
  } finally {
    engine.close();
  }
});
