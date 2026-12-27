import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine, extractFacts } from '../lib/memory/engine.js';

const owner = { role: 'desk', subject: 'me', speaker: 'me', audience: ['me'] };
const read = { ...owner, at: 10, text: '溪畔剧团在哪里排练？' };
const scope = { anchors: ['溪畔剧团'], includeSince: 1 };
const quote = '溪畔剧团在春风剧场排练。';
const preference = '我用平板看横版画册时习惯锁住方向，省得一歪就转过去。';

function setup(t) {
  const engine = new MemoryEngine(':memory:', { observationDays: 1 });
  t.after(() => engine.close());
  function add(at, text, extra) {
    const receipt = engine.write({
      ...owner,
      at,
      id: String(at),
      text,
      captureEpisodes: 'conversation',
      ...extra,
    });
    assert.equal(receipt.stored, 1, text);
  }
  add(1, quote);
  const reading = engine.listObservations(read);
  assert.equal(reading.length, 1);
  assert.equal(reading[0].value, quote);
  return { engine, add, reading };
}

test('only a verified reading can skip an unrelated preference without exporting it', (t) => {
  const { engine, add, reading } = setup(t);
  add(2, preference);
  assert.equal(engine.completeLookupSources(read, scope), null);
  assert.deepEqual(engine.completeLookupSources(read, { ...scope, reading }), reading);
  const edited = [{ ...reading[0], value: '溪畔剧团在别处排练。' }];
  assert.equal(engine.completeLookupSources(read, { ...scope, reading: edited }), null);
  const related = { ...read, text: '溪畔剧团排练时用平板吗？' };
  assert.equal(engine.completeLookupSources(related, { ...scope, reading }), null);
});

test('a shared source phrase, private instruction or withdrawal still vetoes the reading', (t) => {
  for (const text of [
    '我去春风剧场时习惯步行。',
    '当我说「晚安」时，请先列要点。',
    '我用平板看横版画册时习惯锁住方向，刚才那条不算。',
  ]) {
    const { engine, add, reading } = setup(t);
    add(2, text);
    assert.equal(engine.completeLookupSources(read, { ...scope, reading }), null, text);
  }
});

test('only private, current, whole statements qualify as independent settings', (t) => {
  const [fact] = extractFacts(preference);
  assert.equal(fact.kind, 'preference');
  for (const [kind, text, extra] of [
    ['shared', preference, { audience: ['me', 'guest'] }],
    ['expired', preference, { facts: [{ ...fact, until: 5 }] }],
    ['excerpt', preference + '排练改到南厅。', { facts: [{ ...fact, quote: preference }] }],
    ['command', preference, { command: true }],
  ]) {
    const { engine, add, reading } = setup(t);
    add(2, text, extra);
    assert.equal(engine.completeLookupSources(read, { ...scope, reading }), null, kind);
  }
});

test('a hidden or expired archived quote still vetoes a reading', (t) => {
  const { engine, add, reading } = setup(t);
  add(0, '我的编辑器是Vim。');
  assert.equal(engine.listObservations(read).length, 2);
  const hidden = { ...read, conversationStart: { at: 1, id: '1' } };
  const expired = { ...read, at: 86_400_000 };
  assert.ok(engine.listStates(expired).some((r) => r.value === 'Vim'));
  for (const input of [hidden, expired]) {
    assert.deepEqual(engine.listObservations(input), reading);
    assert.equal(engine.completeLookupSources(input, { ...scope, includeSince: 0, reading }), null);
  }
});

const fieldUpdate = '茶杯换成青花瓷，放进柜子里了。';
test('a passive field mention cannot veto an unrelated reading or become evidence', (t) => {
  const { engine, add, reading } = setup(t);
  add(2, '我洗茶杯时听见窗外有小鸟叫。');
  add(3, fieldUpdate);
  const proof = { ...scope, reading };
  const visible = engine.listObservations(read);
  assert.deepEqual(
    visible.map((r) => r.id),
    ['3', '1'],
  );
  assert.equal(engine.completeLookupSources(read, scope), null);
  for (let i = 0; i < 2; i++) assert.deepEqual(engine.completeLookupSources(read, proof), visible);
  for (const input of [
    { ...read, text: '剧团的茶杯在哪里？' },
    { ...read, text: '排练时听见了什么鸟叫？' },
    { ...read, asOf: read.at },
    { ...read, audience: ['me', 'guest'] },
    { ...read, conversationStart: { at: 1, id: '1' } },
  ])
    assert.equal(engine.completeLookupSources(input, proof), null);
});
test('an omitted correction or related phrase still prevents a partial answer', (t) => {
  for (const text of [
    '剧团送来一套新茶杯。',
    '更正，关于茶杯说的那条作废。',
    '刚才那条有误，我把茶杯收进去了。',
  ]) {
    const { engine, add, reading } = setup(t);
    add(2, text);
    add(3, fieldUpdate);
    assert.equal(engine.completeLookupSources(read, { ...scope, reading }), null, text);
  }
});
test('the original receipt and an unbound statement are required', (t) => {
  for (const extra of [
    { command: true },
    { facts: [{ kind: 'fact', key: '茶杯', cue: '茶杯', value: '玻璃', mode: 'explicit' }] },
  ]) {
    const { engine, add, reading } = setup(t);
    add(2, '洗好茶杯后我就在沙发上睡着了。', extra);
    add(3, fieldUpdate);
    assert.equal(engine.completeLookupSources(read, { ...scope, reading }), null);
  }
});
