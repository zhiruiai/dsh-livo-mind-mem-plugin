import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { localReading } from '../lib/retrieval/active-recall.js';
import { responseContext } from '../lib/harness/recall-context.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';

const scope = { role: 'desk', subject: 'me', speaker: 'me', audience: ['me'] };
const fabric = [
  '我买的棉布一共八米，先裁了十块，每块四十厘米。',
  '裁好的棉布每块都剪短五厘米，碎布扔了。',
  '剩下的棉布我又剪了六十厘米做桌布。',
];
const question = '剩下的棉布还有多少厘米？';
function read(t, lines, text = question) {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  for (const [at, value] of lines.entries()) {
    const turn = { ...scope, at, text: value, id: String(at) };
    engine.write({ ...turn, captureEpisodes: 'conversation', facts: engine.extractFacts(turn) });
  }
  const read = { ...scope, text, at: 10 };
  return localReading({ engine, read, live: false, revision: engine.revision() }, true)?.resolve();
}

test('split stock and later offcuts stay separate in a complete tentative reading', (t) => {
  const result = read(t, fabric);
  assert.equal(result.tentative, true);
  assert.equal(result.value, null);
  const context = responseContext(result, null, new Set(), [], question);
  const prompt = renderMemoryContext(context, question);
  assert.match(prompt, /统一单位.*不能重复扣除/u);
  assert.ok(fabric.every((s) => prompt.includes(s)));
  assert.equal(renderMemoryContext(context, question, 30), '');
  const juice = read(
    t,
    [
      '我装的果汁一共四升，先分了五瓶，每瓶四百毫升。',
      '装好的果汁每瓶都倒掉五十毫升。',
      '余下的果汁我又取了两百毫升做冰棒。',
    ],
    '余下的果汁还有多少毫升？',
  );
  assert.match(juice.intent, /不能重复扣除/u);
});

test('incomplete, mismatched or reversed allocations give no stock guidance', (t) => {
  for (const lines of [
    fabric.slice(1),
    fabric.toReversed(),
    [fabric[0], fabric[1].replace('每块', '每卷'), fabric[2]],
    [fabric[0], fabric[1].replace('扔了', '放回了'), fabric[2]],
  ])
    assert.equal(read(t, lines)?.intent, undefined);
});
