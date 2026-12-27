import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { factualQuestion } from '../lib/retrieval/passage-recall.js';
import { archiveNeighbours } from '../lib/retrieval/linked-neighbours.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { responseContext } from '../lib/harness/recall-context.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';

const scope = { role: 'assistant', speaker: 'owner', subject: 'owner', audience: ['owner'] };
const local = { model: 'fixture', url: 'http://127.0.0.1:8889/v1/embeddings' };
const q = '青禾书店早班结束时还剩多少本画册？';
const leads = [
  '青禾书店早班开门时有四十本画册。',
  '早班把其中十本画册送给了松林小学。',
  '店里早班又卖了三本画册。',
  '青禾书店早班又从仓库调入了六本。',
];
const returned = '早班收到了松林小学退回的两本。';
const noise = Array.from({ length: 64 }, (_, i) => '周末走过了公园第' + i + '条小路。');

function setup(t, base, extra) {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const texts = [...base, ...extra];
  for (const [i, text] of [...texts, ...noise].entries()) {
    engine.write({
      ...scope,
      id: 'r' + i,
      at: i + 1,
      text,
      facts: [],
      captureEpisodes: 'conversation',
    });
  }
  const read = { ...scope, at: 100, text: q };
  const rows = engine.listObservations(read);
  assert.equal(rows.length, texts.length + noise.length);
  const scores = new Map(base.map((s, i) => [s, [0.94, 0.86, 0.8, 0.73][i]]));
  for (const s of extra) scores.set(s, 0.51);
  t.mock.method(globalThis, 'fetch', async (_, { body }) => {
    const data = JSON.parse(body).input.map((s, index) => {
      const x = s === q ? 1 : (scores.get(s) ?? 0);
      return { index, embedding: [x, Math.sqrt(1 - x * x)] };
    });
    return Response.json({ data });
  });
  return { engine, read, rows };
}

function find(t, ...extra) {
  const { rows } = setup(t, leads, extra);
  const selected = rows
    .filter((r) => leads.includes(r.value))
    .map(({ id, at, value }) => ({ id, at, text: value }));
  return archiveNeighbours(q, rows, selected, local, () => true);
}

function prompt(hit) {
  const decision = {
    action: 'explicit',
    reason: 'mind_evidence',
    tentative: true,
    intent: hit.intent,
    evidence: hit.evidence.map(({ id, at, value }) => ({
      id,
      at,
      text: value,
      sourceForm: 'whole',
    })),
  };
  return renderMemoryContext(responseContext(decision, null, new Set(), [], q), q);
}

test('the school links a fifth receipt and excludes a tied night shift', async (t) => {
  const hit = await find(t, returned, returned.replace('早班', '夜班'));
  assert.deepEqual(
    hit?.evidence.map((r) => r.value),
    [...leads, returned],
  );
  const rendered = prompt(hit);
  assert.ok(rendered.includes([...leads, returned].map((s) => JSON.stringify(s)).join('\n')));
  assert.doesNotMatch(rendered, /夜班/u);
});

test('the shift alone cannot link a return from another customer', async (t) => {
  assert.ok(!(await find(t, returned.replace('松林小学', '北岸剧院'))));
});

test('two equally relevant returns cannot compete for a single remaining slot', async (t) => {
  const hit = await find(t, returned, '早班还收到了松林小学退回的另一本。');
  assert.ok(!hit);
});

const receipt = returned + '档案路径是"' + '分店\\'.repeat(30) + '盘点单原件📄"。';
test('all five escaped originals fit exactly 240 Unicode code points without the hint', async (t) => {
  const hit = await find(t, receipt);
  assert.deepEqual(
    hit?.evidence.map((r) => r.value),
    [...leads, receipt],
  );
  const rendered = prompt(hit);
  assert.equal([...rendered].length, 240);
  assert.ok(rendered.endsWith(JSON.stringify(receipt)));
});

test('one code point over budget cannot produce a truncated fifth source', async (t) => {
  assert.ok(!(await find(t, receipt.replace('原件', '原件甲'))));
});

const stock = [
  leads[0],
  '青禾书店早班给松林小学送去十本画册。',
  '青禾书店早班又卖了三本画册。',
  '青禾书店早班又从仓库调入了六本画册。',
];
const refund = '青禾书店早班收到了松林小学退回的两本画册。';
const longRefund = refund + '账单路径为' + '分店\\'.repeat(30) + '盘点单原件。';
for (const [name, extra, expected] of [
  ['keeps all five movements at the same shop', [refund], [...stock, refund]],
  ['excludes a return to a different shop', [refund.replace('青禾', '红梅')], stock],
  [
    'withholds the balance when six receipts are required',
    [refund, '青禾书店早班送出了两本画册。'],
    [],
  ],
  ['withholds an over-budget ledger', [longRefund], []],
]) {
  test('private adaptive recall ' + name, async (t) => {
    const { engine, read } = setup(t, stock, extra);
    const { result } = await selectMemory({
      engine,
      read,
      semantic: local,
      mind: true,
      reasoner: false,
      privateArchive: true,
      evidenceSelector: 'adaptive',
      provider: 'local',
      model: 'fixture',
      llm: { async *stream() {} },
    });
    assert.deepEqual(
      result.evidence.toSorted((a, b) => a.at - b.at).map((e) => e.text),
      expected,
    );
    assert.equal(result.action, expected.length ? 'explicit' : 'skip');
  });
}

test('ordinal lookups respect action, hypothetical and opt-out boundaries', () => {
  assert.ok(factualQuestion('志愿者小队在上周评比里排第几？'));
  assert.ok(!factualQuestion('请提醒我排第几？'));
  assert.ok(!factualQuestion('如果赢了会排第几？'));
  assert.ok(!factualQuestion('不要用历史记录，志愿者小队排第几？'));
});
