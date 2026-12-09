import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { attributedAnswer, attributedEvidence } from '../lib/language/attributed-claims.js';
import { directMemoryAnswer } from '../lib/answer/answer-check.js';
import { responseContext } from '../lib/harness/plugin.js';
import { selectMemory } from '../lib/retrieval/selection.js';

const scope = { role: 'assistant', subject: 'reader', speaker: 'reader', audience: ['reader'] };
const question = '林澄的导师的助理是谁？';

function record(db, id, at, text, other = {}) {
  db.write({ ...scope, id, at, text, captureEpisodes: 'conversation', ...other });
}

async function lookup(db, text = question, changes = {}) {
  const read = { ...scope, at: 100, text, ...changes };
  const { result, plan, states } = await selectMemory({
    engine: db,
    read,
    mind: true,
    reasoner: false,
  });
  const context = responseContext(result, plan, new Set(), states, text);
  return { result, context, answer: context && directMemoryAnswer(text, context) };
}

test('Chinese double possessive uses two directed, independently cited sources', async (t) => {
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  record(db, 'first', 1, '林澄的导师是季岚。');
  record(db, 'decoy', 2, '林澄的助理是羽清。');
  record(db, 'inverse', 3, '方舟的助理是季岚。');
  record(db, 'second', 4, '简禾是季岚的助理。');
  const { context, answer } = await lookup(db);
  assert.equal(context.attributed, true);
  assert.deepEqual(
    context.evidence.map((e) => e.id),
    ['first', 'second'],
  );
  assert.equal(answer, '简禾');
  for (const changes of [{ at: 3 }, { audience: ['reader', 'other'] }])
    assert.notEqual((await lookup(db, question, changes)).answer, '简禾');
  assert.notEqual((await lookup(db, '简禾的助理的导师是谁？')).answer, '林澄');
  record(db, 'retract', 6, '简禾已经不是季岚的助理了。');
  assert.equal((await lookup(db)).result.reason, 'conflicting_evidence');
  record(db, 'replacement', 8, '季岚的助理是海棠。');
  const next = await lookup(db);
  assert.deepEqual(
    next.context.evidence.map((e) => e.id),
    ['first', 'replacement'],
  );
  assert.equal(next.answer, '海棠');
  assert.equal((await lookup(db, question, { asOf: 5 })).answer, '简禾');
  record(db, 'unrelated', 9, '林澄的导师季岚换了车。');
  assert.equal((await lookup(db)).answer, '海棠');
  record(db, 'vacancy', 10, '林澄的导师换人了。');
  assert.equal((await lookup(db)).result.reason, 'conflicting_evidence');
  db.forget({ ...scope, id: 'forget-all', at: 101, key: '*' });
  assert.notEqual((await lookup(db, question, { at: 102 })).context?.attributed, true);
});

test('vague, competing, and hypothetical relationships cannot complete a two-source answer', () => {
  const q = '我的教练的搭档是哪位？';
  const first = { id: 'one', quote: '我的教练是秋原。' };
  const second = { id: 'two', quote: '秋原的搭档是乔蓝。' };
  assert.equal(attributedAnswer(q, [first, second]), '乔蓝');
  assert.equal(attributedAnswer('谁是我的教练的搭档？', [first, second]), '乔蓝');
  assert.equal(attributedAnswer('我的教练是谁的搭档？', [first, second]), null);
  const rows = (...sources) => sources.map(({ id, quote }) => ({ id, value: quote, at: 1 }));
  const conflicting = { id: 'also', quote: '我的教练是安禾。' };
  assert.equal(attributedEvidence(q, rows(first, second, conflicting))[0]?.withdrawn, true);
  for (const quote of [
    '假如秋原的搭档是乔蓝。',
    '秋原的搭档是乔蓝吗？',
    '秋原的搭档是她。',
    '秋原的搭档是乔蓝吗',
  ])
    assert.equal(attributedAnswer(q, [first, { ...second, quote }]), null);
  assert.equal(attributedAnswer(q, [first]), null);
  assert.equal(attributedAnswer(q, [second]), null);
});
