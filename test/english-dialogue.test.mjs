import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { rankPassages } from '../lib/retrieval/passage-recall.js';
import { selectMemory } from '../lib/retrieval/selection.js';

const scope = { role: 'scribe', subject: 'user', audience: ['user'] };
const query = 'What did Noor recommend for the linen banner outdoors?';
const question = 'Mara: Which dye would work for the linen banner outdoors?';
const answer = 'Noor: It should be indigo.';

function archive(t) {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const note = (id, at, text, extra = {}) =>
    engine.write({
      ...scope,
      speaker: 'user',
      captureEpisodes: 'conversation',
      facts: [],
      id,
      at,
      text,
      ...extra,
    });
  const read = { ...scope, at: 600_000, text: query };
  const recall = async (text = query, props = {}) =>
    (await rankPassages({ engine, read: { ...read, text }, ...props })).map((row) => row.id);
  return { engine, note, read, recall };
}

test('a named reply inherits the topic of its question and retains its own exact citation', async (t) => {
  const { engine, note, read } = archive(t);
  note('other', 1, 'Noor: I painted the linen banner last February.');
  note('question', 100, question);
  note('reply', 102, answer);
  const { result } = await selectMemory({
    engine,
    read,
    reasoner: false,
    semantic: { model: 'local' },
  });
  assert.equal(result.tentative, true);
  assert.deepEqual(
    result.evidence.map((e) => [e.id, e.text]),
    [['reply', answer]],
  );
});

test('reported exchanges can supply both the answer and an attributable context', async (t) => {
  const { note, recall } = archive(t);
  note('ask', 100, 'I asked Noel which hall could fit the winter choir.');
  note('reply', 105, 'Noel recommended the north gallery.');
  assert.deepEqual(await recall('What was Noel’s recommendation for the winter choir?'), [
    'reply',
    'ask',
  ]);
});

test('other speakers, intervening remarks, distant replies and ambiguous exchanges do not borrow the topic', async (t) => {
  const { note, recall } = archive(t);
  note('ask1', 100, question);
  note('aside', 101, 'Basil: I brought a newspaper.');
  note('elsewhere', 102, answer);
  assert(!(await recall()).includes('elsewhere'));
  note('ask2', 103, question);
  note('late', 200_000, answer);
  assert(!(await recall()).includes('late'));
  note('ask3', 200_100, question);
  note('reply3', 200_101, answer);
  assert(
    !(await recall('What did Mara recommend to Noor for the linen banner outdoors?')).includes(
      'reply3',
    ),
  );
  note('ask4', 200_110, question);
  note('reply4', 200_111, 'Noor: I would try sienna.');
  const ids = await recall();
  assert(!ids.includes('reply3') && !ids.includes('reply4'));
});

test('an unavailable anchor, or a stale or unauthorized answer, cannot establish a dialogue match', async (t) => {
  const { engine, note, read, recall } = archive(t);
  note('ask', 100, question, { facts: [{ key: 'topic', kind: 'fact', value: 'linen banner' }] });
  note('reply', 101, answer, { facts: [{ key: 'palette', kind: 'fact', value: 'indigo' }] });
  assert.deepEqual(await recall(), ['reply']);
  const excluded = new Set(['topic']);
  assert(!(await recall(query, { excludedKeys: excluded })).includes('reply'));
  assert(
    !(await recall(query, { read: { ...read, audience: ['user', 'guest'] } })).includes('reply'),
  );
  assert(!(await recall(query, { read: { ...read, asOf: 100 } })).includes('reply'));
  engine.forget({ ...scope, at: 102, speaker: 'user', id: 'forget', key: 'palette' });
  assert(!(await recall()).includes('reply'));
});

test('a named speaker changing the subject does not supply the answer', async (t) => {
  const { note, recall } = archive(t);
  note('ask', 100, question);
  note('unrelated', 101, 'Noor: I left my car at the garage.');
  assert(!(await recall()).includes('unrelated'));
});

test('a retraction is cited for the current reply and accompanies the old wording in a historical lookup', async (t) => {
  const { engine, note, read, recall } = archive(t);
  note('ask', 100, question);
  note('reply', 101, answer);
  note('withdraw', 110, 'Noor retracted her recommendation about the outdoor linen banner.');
  const options = { engine, read, reasoner: false, semantic: { model: 'local' } };
  const { result } = await selectMemory(options);
  assert.deepEqual(
    result.evidence.map((e) => e.id),
    ['withdraw'],
  );
  assert.deepEqual(
    await recall('What did Noor originally recommend for the outdoor linen banner?'),
    ['withdraw', 'reply'],
  );
  assert.deepEqual(await recall(query, { read: { ...read, asOf: 104 } }), ['reply']);
  note('fresh', 120, 'Noor: I now recommend saffron for the outdoor linen banner.');
  assert.deepEqual(await recall(), ['fresh']);
});

test('other speakers and unrelated subjects cannot retract a named answer', async (t) => {
  const { note, recall } = archive(t);
  note('ask', 100, question);
  note('reply', 101, answer);
  note('other-speaker', 103, 'Mara withdrew her recommendation about the outdoor linen banner.');
  note('other-topic', 105, 'Noor: I retract my recommendation for the indoor mirrors.');
  assert.deepEqual(await recall(), ['reply']);
  note('withdraw', 110, 'Noor: I take back my advice on the linen banner.');
  assert.deepEqual(await recall(), ['withdraw']);
  note('renewed', 120, 'Noor reaffirmed her original recommendation for the linen banner.');
  assert.deepEqual(await recall(), ['renewed', 'reply']);
});
