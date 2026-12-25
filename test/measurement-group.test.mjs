import assert from 'node:assert/strict';
import test from 'node:test';
import { measurementGroup } from '../lib/retrieval/evidence-pair.js';
import { MemoryEngine } from '../lib/memory/engine.js';
import { linkedRecall } from '../lib/retrieval/linked-recall.js';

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

test('a shifted session can span 64 other memories, but cannot survive an anonymous correction', () => {
  const engine = new MemoryEngine(':memory:');
  const scope = { role: 'assistant', subject: 'owner', speaker: 'owner', audience: ['owner'] };
  const now = Date.now();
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
    add('最终只上了30分钟。');
    assert.equal(linkedRecall(engine, read)?.answer, undefined);
  } finally {
    engine.close();
  }
});
