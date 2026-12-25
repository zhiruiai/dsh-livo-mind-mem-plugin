import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { responseContext } from '../lib/harness/recall-context.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';

const scope = { role: 'helper', subject: 'owner', speaker: 'owner', audience: ['owner'] };
function archive(t, lines) {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  lines.forEach((text, i) =>
    engine.write({
      ...scope,
      id: 'ev' + i,
      at: i + 1,
      text,
      facts: [],
      captureEpisodes: 'conversation',
    }),
  );
  return engine;
}
async function ask(engine, text, choose, overrides = {}) {
  const calls = [];
  const llm = {
    async *stream(req) {
      const input = JSON.parse(req.messages[0].content[0].text);
      calls.push(input);
      const output = await choose(input);
      yield { type: 'block-end', index: 0, block: { type: 'text', text: JSON.stringify(output) } };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };
  const { result, plan, states } = await selectMemory({
    engine,
    read: { ...scope, at: 1000, text },
    llm,
    provider: 'local',
    model: 'fixture',
    mind: true,
    privateArchive: true,
    reasoner: false,
    evidenceSelector: 'adaptive',
    ...overrides,
  });
  const context = responseContext(result, plan, new Set(), states, text);
  return { calls, result, prompt: renderMemoryContext(context, text) };
}
const pick =
  (lines) =>
  ({ options }) => ({
    intent: 'fact',
    ids: lines.map((value) => options.find((o) => o.value === value)?.id),
  });
test('a single decision can follow an indirect object through three original statements', async (t) => {
  const lines = [
    '我给新买的打印机取名小墨。',
    '小墨的耗材是柏木商行供应的。',
    '柏木商行的取货点在柳巷。',
  ];
  const engine = archive(t, [...lines, '邻居用的相机是白沙供应的。']);
  const { calls, prompt } = await ask(
    engine,
    '新买的打印机耗材供应商的取货点在哪里？',
    pick(lines),
  );
  assert.equal(calls.length, 1);
  for (const line of lines) assert(prompt.includes(line), prompt);
  assert(!prompt.includes('白沙'));
});

test('old preferences keep their complete update even after the recent archive window moves on', async (t) => {
  const sources = ['周末我通常去北馆。', '不再去北馆了，改去南馆。'];
  const engine = archive(t, [
    ...sources,
    ...Array.from({ length: 110 }, (_, i) => '展区第' + i + '号展品今天入库了。'),
  ]);
  const query = '这星期空下来的时候可以去哪儿？';
  const { calls, prompt } = await ask(engine, query, ({ options }) => ({
    intent: 'fact',
    ids: [options.find((o) => o.cue === '周末去处')?.id],
  }));
  assert.equal(calls.length, 1);
  assert.match(prompt, /周末我通常去北馆[\s\S]+改去南馆/u);
  assert.doesNotMatch(JSON.stringify(calls), /北馆/u);
});

test('adaptive mode does not pay for a second plan if a factual selector returns invalid data', async (t) => {
  const engine = archive(t, ['我的雨衣挂在竹架上。', '竹架放在榕树旁。', '我后来在树下看书。']);
  const { calls, prompt } = await ask(
    engine,
    '我的雨衣挂的架子在哪儿？',
    () => ({ intent: 'fact', ids: [88] }),
    { reasoner: true },
  );
  assert.equal(calls.length, 1);
  assert.doesNotMatch(prompt, /88/u);
});

test('a model cannot combine incompatible dates into a three-source attribution', async (t) => {
  const lines = [
    '周二打印机叫小墨。',
    '周三小墨的耗材是柏木商行供应的。',
    '柏木商行的取货点在柳巷。',
  ];
  const engine = archive(t, lines);
  const { calls, prompt } = await ask(engine, '打印机耗材供应商的取货点在哪里？', pick(lines));
  assert.equal(calls.length, 1);
  assert.equal(prompt, '');
});

test('a forget during model selection invalidates the proposed group', async (t) => {
  const lines = [
    '新买的打印机取名小墨。',
    '小墨的耗材是柏木商行供应的。',
    '柏木商行的取货点在柳巷。',
  ];
  const engine = archive(t, lines);
  const { calls, prompt } = await ask(engine, '新买的打印机耗材供应商的取货点在哪里？', (input) => {
    engine.forget({ ...scope, id: 'forget-printer', at: 999 });
    return pick(lines)(input);
  });
  assert.equal(calls.length, 1);
  assert.doesNotMatch(prompt, /柏木|小墨|柳巷/u);
});

test('a directly verified field needs no selection or planning request', async (t) => {
  const engine = archive(t, []);
  const row = { ...scope, at: 1, id: 'city', text: '我住在苏州。' };
  engine.write({ ...row, facts: engine.extractFacts(row), captureEpisodes: 'conversation' });
  const { calls, prompt } = await ask(engine, '我住在哪里？', () => ({ intent: 'skip', ids: [] }), {
    reasoner: true,
  });
  assert.equal(calls.length, 0);
  assert.match(prompt, /苏州/u);
});

test('a complete three-source calculation survives a stronger pair in local recall', async (t) => {
  const cases = [
    [
      '做完书袋，手里的红绳还剩多少米？',
      '0.14米',
      '我要做三个书袋。',
      '每个书袋需要0.29米红绳。',
      '红绳原来有101厘米，只用来做书袋。',
    ],
    [
      '这次野营，退还押金后我们平摊下来每人花了多少元？',
      '43.5元',
      '这次野营的押金是120元，已全额退回。',
      '这次野营的费用由包括我在内的6个人平摊。',
      '这次野营我们连同押金一共付了381元。',
    ],
    [
      '周日去徒步，我开始返程时是星期几几点？',
      '周一00:30',
      '周日去徒步，我到山顶后休息45分钟就开始返程。',
      '这次徒步从东门走到山顶要35分钟。',
      '周日我23点10分从东门出发去徒步。',
    ],
  ];
  for (const [q, answer, ...rows] of cases) {
    for (const extras of [
      [],
      ['我原来有八十张彩纸。'],
      Array.from({ length: 16 }, (_, i) => '音乐馆的储物柜编号为' + i + '。'),
    ]) {
      const engine = archive(t, [...rows, ...extras]);
      const { prompt, calls } = await ask(engine, q, () => assert.fail('local only'), {
        evidenceSelector: false,
      });
      assert(prompt.includes(' = ' + answer), prompt || q);
      assert(
        rows.every((s) => prompt.includes(s)),
        prompt,
      );
      assert.equal(calls.length, 0);
    }
    const changed = archive(t, [...rows, rows[0].replace('。', '这条作废。')]);
    const { prompt } = await ask(changed, q, () => assert.fail('local only'), {
      evidenceSelector: false,
    });
    assert.doesNotMatch(prompt, / = /u);
  }
});

test('a complete arithmetic pair avoids selecting unrelated profile facts in small archives', async (t) => {
  const engine = archive(t, []);
  const lines = ['我住在苏州。', '我原来有八十张彩纸。', '我给十二名学生每人发了三张彩纸。'];
  lines.forEach((text, i) => {
    const row = { ...scope, at: i + 1, id: 'record' + i, text };
    engine.write({ ...row, facts: engine.extractFacts(row), captureEpisodes: 'conversation' });
  });
  for (const adaptive of [true, false]) {
    const { calls, prompt } = await ask(
      engine,
      '我的彩纸还剩多少张？',
      () => ({ intent: 'fact', ids: [1, 2, 3] }),
      {
        reasoner: adaptive,
        evidenceSelector: adaptive && 'adaptive',
      },
    );
    assert.equal(calls.length, 0, prompt);
    assert.match(prompt, /80 − 12 × 3 = 44张/u);
    assert.doesNotMatch(prompt, /苏州/u);
  }
});
