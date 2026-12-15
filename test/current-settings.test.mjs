import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';
import { responseContext } from '../lib/harness/recall-context.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';

const identity = { subject: 'local', speaker: 'local', audience: ['local'], role: 'private' };
function history(t) {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  let i = 0;
  const add = (text) =>
    engine.write({ ...identity, text, at: ++i, id: 'm' + i, captureEpisodes: 'conversation' });
  async function ask(text, extra = {}) {
    const read = { ...identity, at: 100, text, ...extra };
    const { result } = await selectMemory({ engine, read, mind: true, reasoner: false });
    const context = responseContext(result, null, new Set(), [], text);
    const answer = verifyLinkedAnswer(engine, read, result.evidence, 'current');
    if (answer && context) context.verifiedLink = { question: text, answer };
    return { answer, result, context: renderMemoryContext(context, text) };
  }
  return { add, ask };
}

test('a named category change applies only to the listed items', async (t) => {
  const { add, ask } = history(t);
  add('记账时纸张和墨水都算作日用，零食算餐费。');
  add('我新建了一个“办公”分类，以后买纸张和墨水都记到这里，零食照旧。');
  const q = '我又买了一瓶墨水，这笔钱现在记在哪一类？';
  assert.equal((await ask(q)).answer, '办公');
  for (const item of ['零食', '隐形墨水', '墨水笔']) {
    assert.equal((await ask(q.replace('墨水', item))).answer, null);
  }
  assert.equal((await ask('墨水原先记在哪一类？')).answer, null);
  add('墨水的分类已经撤回。');
  assert.equal((await ask(q)).answer, null);
});

test('a reminder lookup uses the revised lead time of the requested event, never setting an alert', async (t) => {
  const { add, ask } = history(t);
  add('周二讲座在会前半小时提醒，周四讲座提前五分钟提醒。');
  add('从本周起，周二讲座的提醒改到会前一刻钟，周四的照旧。');
  const q = '下周二的讲座，按我最新的设置该提前多久提醒我？';
  const found = await ask(q);
  assert.equal(found.answer, '一刻钟');
  assert.match(found.context, /周二讲座的提醒改到会前一刻钟/);
  assert.match(found.context, /"一刻钟"（十五分钟）/);
  assert.doesNotMatch(found.context, /半小时|(?<!十)五分钟/);
  assert.equal((await ask(q.replace('周二', '周四'))).answer, null);
  assert.equal((await ask('下周二讲座请提前十分钟提醒我。')).answer, null);
  assert.equal((await ask(q, { audience: ['local', 'visitor'] })).answer, null);
  add('周二讲座的提醒已经取消。');
  assert.equal((await ask(q)).answer, null);
});
