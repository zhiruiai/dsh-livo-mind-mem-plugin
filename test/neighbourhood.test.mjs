import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryEngine } from '../lib/memory/engine.js';
import { neighbourhood } from '../lib/retrieval/neighbourhood.js';
import { delayReport, linkedSources } from '../lib/retrieval/evidence-pair.js';
import { rankPassages } from '../lib/retrieval/passage-recall.js';

const q = '海报比赛获得铜奖的作品原稿最后存放在什么容器里？';
const notes = [
  '本次海报比赛，画松林的作品得了金奖，画溪水的作品得了铜奖。',
  '松林那张是子初画的，溪水那张是如兰画的。',
  '子初把原稿交给了罗姐，如兰把原稿交给了石哥。',
  '罗姐用文件袋存放收到的原稿，石哥用木箱存放收到的原稿。',
];
const filler = Array.from({ length: 96 }, (_, i) => '橱窗陈列第' + i + '件陶器。');
const rows = (a) => a.map((value) => ({ value }));

test('a sparse private collection keeps middle sources and falls back on ambiguity', () => {
  const archive = rows([...notes, ...filler]);
  for (const view of [archive, archive.toReversed()]) {
    const group = neighbourhood(q, view);
    assert.deepEqual(
      group,
      view.filter((r) => notes.includes(r.value)),
    );
  }
  assert.equal(neighbourhood('什么东西能避雨？', archive), undefined);
  assert.equal(neighbourhood(q, [...archive, { value: '一段对话', dialogue: true }]), undefined);
  assert.equal(
    neighbourhood(q, rows([...notes, ...filler.map((s) => '溪水的画稿，' + s)])),
    undefined,
  );
  assert.deepEqual(linkedSources(q, [notes[0]], notes), notes.slice(1));
  const rival = '石哥和罗姐都用塑料桶存放原稿。';
  assert(!linkedSources(q, [notes[0]], [...notes, rival]).includes(notes[3]));
});

test('private passage retrieval sends only authenticated neighbours, with a full-search opt-out', async (t) => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const scope = { role: 's', subject: 'me', speaker: 'me', audience: ['me'] };
  for (const [i, text] of [...notes, ...filler].entries())
    engine.write({
      ...scope,
      id: String(i),
      at: i + 1,
      text,
      captureEpisodes: 'conversation',
      facts: [],
    });
  const read = { ...scope, text: q, at: 120 };
  const inputs = [];
  t.mock.method(globalThis, 'fetch', async (_, { body }) => {
    const { input } = JSON.parse(body);
    inputs.push(...input);
    return Response.json({
      data: input.map((s, index) => ({
        index,
        embedding: s === q || s === notes[0] ? [1, 0] : [0, 1],
      })),
    });
  });
  const semantic = { url: 'http://127.0.0.1:1', model: 'fixture' };
  const lookup = (config) => rankPassages({ engine, read, semantic: config, expand: true });
  const evidence = await lookup(semantic);
  assert.deepEqual(
    evidence.map((e) => e.text),
    notes,
  );
  assert.equal(inputs.length, 5);
  assert.ok(notes.every((n) => inputs.includes(n)));
  await lookup({ ...semantic, model: 'all', passageCandidates: 0 });
  assert.ok(filler.every((s) => inputs.includes(s)));
});

test('a timestamp is not a location and a reported delay is not a reminder request', (t) => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const facts = (text) =>
    engine.extractFacts({ text, role: 's', subject: 'u', speaker: 'u', audience: ['u'], at: 1 });
  assert.equal(facts('我把面包放进烤箱。')[0].value, '烤箱');
  assert.deepEqual(facts('我把面包放进烤箱时是下午两点。'), []);
  const report = '领队提醒我天气转凉，营地开放得比原计划晚两天。';
  assert(delayReport(report));
  for (const s of ['请你', '麻烦', '帮忙', '如果', '记得'])
    assert(!delayReport(report.replace('领队', s)), s);
});
