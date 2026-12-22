// A controlled regression test, not a sample of natural user queries.
import assert from 'node:assert/strict';
import { MemoryEngine } from '../../lib/memory/engine.js';
import { selectMemory } from '../../lib/retrieval/selection.js';
import { verifyLinkedAnswer } from '../../lib/retrieval/linked-recall.js';

const scope = { role: 'guide', speaker: 'self', subject: 'self', audience: ['self'] };
let scenarios = 0;
async function check(day, part, other, activity, start, end) {
  const engine = new MemoryEngine(':memory:');
  let at = 0;
  function put(text) {
    engine.write({ ...scope, text, at: ++at, id: String(at), captureEpisodes: 'conversation' });
  }
  async function ask(text, expected) {
    const read = { ...scope, text, at: ++at };
    const { result } = await selectMemory({ engine, read, mind: true, reasoner: false });
    const verify = (extra = {}) =>
      verifyLinkedAnswer(engine, { ...read, ...extra }, result.evidence, 'question');
    assert.equal(verify(), expected, text);
    assert.equal(verify({ audience: ['self', 'guest'] }), null);
    return () => verify({ at: at + 1 });
  }
  try {
    const scene = '周' + day + part,
      adjacent = '周' + day + other;
    const query = '我每' + scene + '一般去哪里' + activity + '？';
    // Deliberately share the old venue and the activity across two time slots.
    put('我' + scene + '一般去' + start + activity + '。');
    put(adjacent + '我喜欢去' + start + activity + '。');
    put('最近' + adjacent + '我不去' + start + '了，改去西江湾' + activity + '。');
    const old = await ask(query, start);
    put(start + '装修，' + scene + '的' + activity + '地点已经搬到了' + end + '。');
    assert.equal(old(), null);
    const current = await ask(query, end);
    await ask(query.replace('我每', '我最早每'), start);
    await ask(query.replace(activity, '收集落叶'), null);
    put(scene + '的活动已取消。');
    assert.equal(current(), null);
    await ask(query, null);
    scenarios++;
  } finally {
    engine.close();
  }
}
for (const day of '一二三四五六日')
  for (const [part, other] of [
    ['上午', '下午'],
    ['下午', '上午'],
    ['晚上', '下午'],
  ])
    for (const activity of ['采集标本', '观测星象', '排练合唱'])
      for (const [start, end] of [
        ['翠屏山', '云峰谷'],
        ['云峰谷', '翠屏山'],
      ])
        await check(day, part, other, activity, start, end);
assert.equal(scenarios, 126);
console.log({ scenarios, queries: scenarios * 5, invalidated: scenarios * 2 });
