import assert from 'node:assert/strict';
import test from 'node:test';
import { responseContext } from '../lib/harness/recall-context.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';
import { measurementGroup } from '../lib/retrieval/evidence-pair.js';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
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
    add('再更正一下，这节课只上了40分钟。');
    const latest = evidence();
    assert.equal(latest?.length, 5);
    assert.equal(verifyLinkedAnswer(engine, read, revised, 'q'), null);
    assert.equal(verifyLinkedAnswer(engine, read, latest, 'q'), '10:20');
    assert.equal(
      verifyLinkedAnswer(
        engine,
        read,
        latest.filter((_, i) => i !== 3),
        'q',
      ),
      null,
    );
    const live = responseContext(
      { reason: 'linked_recall', action: 'explicit', tentative: true, evidence: latest },
      null,
    );
    live.verifiedLink = { question: read.text, answer: '10:20' };
    const updated = renderMemoryContext(live, read.text);
    assert(latest.every((r) => updated.includes(r.text)));
    assert.match(updated, /09:10 \+ 30分钟 \+ 40分钟 = 10:20/u);
    assert(!updated.includes('10:10'));
    add('这节课不上了。');
    assert.equal(verifyLinkedAnswer(engine, read, latest, 'q'), null);
    assert.equal(linkedRecall(engine, read)?.answer, undefined);
  } finally {
    engine.close();
  }
});

test('shop dates and headcounts survive an unrelated class change but not an unscoped withdrawal', async (t) => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const scope = { role: 'assistant', subject: 'owner', speaker: 'owner', audience: ['owner'] };
  let at = 0;
  const add = (text) =>
    engine.write({ ...scope, text, at: ++at, id: 'm' + at, captureEpisodes: 'conversation' });
  for (const text of [
    '松桥工坊于2026年1月30日开工。',
    '这次夏令营的志愿者一共分成了三组。',
    '松桥工坊每周六和周日休息。',
    '这次夏令营的志愿者每组有六人。',
    '松桥工坊开工当天算第一个开工日。',
    '这次夏令营的志愿者占总人数的30%。',
    '周四陶艺课比原计划推迟一刻钟开课。',
    '再更正一下，这节课只上了35分钟。',
  ])
    add(text);
  for (let i = 0; i < 70; i++) add('第' + i + '批货已经上架。');
  const examples = [
    ['松桥工坊的第三个开工日是几月几日？', '2月3日'],
    ['这次夏令营一共有多少人？', '60人'],
  ];
  async function check(withdrawn) {
    for (const [text, answer] of examples) {
      const read = { ...scope, at, text };
      const { result } = await selectMemory({
        engine,
        read,
        mind: true,
        reasoner: false,
        privateArchive: true,
        evidenceSelector: false,
      });
      assert.equal(result.evidence.length, withdrawn ? 0 : 3, text);
      assert.equal(
        verifyLinkedAnswer(engine, read, result.evidence, 'q'),
        withdrawn ? null : answer,
      );
    }
  }
  await check(false);
  add('刚才那条不算。');
  await check(true);
});
