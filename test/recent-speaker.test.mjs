import assert from 'node:assert/strict';
import test from 'node:test';
import { sensitiveBoundaryInput } from '../lib/language/boundaries.js';
import { MemoryEngine, isConversationSource } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { singleSpeakerRecall } from '../lib/retrieval/single-speaker-recall.js';
import { factualQuestion } from '../lib/retrieval/passage-recall.js';

test('a report of a failed call is usable, contact values and address requests remain protected', () => {
  assert.equal(sensitiveBoundaryInput('周师傅：电话坏了，所以我去了服务台。'), false);
  assert.equal(isConversationSource('周师傅：电话坏了，所以我去了服务台。'), true);
  assert.equal(sensitiveBoundaryInput('周师傅：马上给王总打个电话。'), true);
  assert.equal(factualQuestion('为什么电话打不通？', true), true);
  for (const text of ['许宁：人事让我回去等电话。','店长：我把这通电话接完就回来。']) {
    assert.equal(sensitiveBoundaryInput(text), false);
    assert.equal(isConversationSource(text), true);
  }
  for (const line of [
    '许宁：等电话，号码在通讯录里。',
    '店长：我把电话打完就联系13800123456。',
    '周师傅：我打电话，号码是一三八零零零零零零零一。',
    '周师傅：给三四五六七八九打电话。',
    '周师傅：请替我打个电话。',
    '周师傅：刚打电话了，联系电话在通讯录。',
    '给我打电话？',
  ])
    assert.equal(sensitiveBoundaryInput(line), true, line);
});

test('a recent incoming call can report a new appointment without disclosing contact information', () => {
  const message = '店员刚来电话，送货改到周五下午了。';
  assert.equal(isConversationSource(message), true);
  for (const notice of [
    '店员刚来电话，我记下了他的号一三·八一·二三·四五·六七·八。',
    '店员刚来电话，送货改到周五下午了。联系他用三·八·二·五。',
    '店员刚来电话，说回拨时要找张姐。',
  ]) assert.equal(isConversationSource(notice), false, notice);
  for (const tail of [
    '联系电话在名片上。', '请给店员打个电话。', '请回拨。', '分机是六号。',
    '号码是八一三。', '报了 1234。', '报了一二三四。', '报了１２３４。',
  ]) {
    const input = message + tail;
    assert.equal(sensitiveBoundaryInput(input), true, tail);
    assert.equal(isConversationSource(input), false, tail);
  }
});

test('a sole attributed self-report may identify a recent activity only for its named speaker', () => {
  const rows = [
    { id: 'note', key: 'observation', at: 1000, value: '方琳：我正在整理上周采集的岩石标本。' },
  ];
  const read = (text, at = 3000) => singleSpeakerRecall({ text, at }, rows).map((r) => r.id);
  assert.deepEqual(read('方琳现在在忙什么？'), ['note']);
  for (const q of [
    '方琳的妹妹在忙什么？',
    '钱新在忙什么？',
    '方琳在找什么？',
    '方琳住在哪个城市？',
  ])
    assert.deepEqual(read(q), []);
  assert.deepEqual(read('方琳现在在忙什么？', 3_000_000), []);
  assert.deepEqual(
    singleSpeakerRecall({ text: '方琳现在在忙什么？', at: 1400 }, [
      { ...rows[0], value: '方琳：我在整理什么？' },
    ]),
    [],
  );
});

test('a descriptive dialogue prompt can request a recollection without question punctuation', () => {
  assert.equal(factualQuestion('根据刚才的谈话，可以得知：', true), true);
  assert.equal(factualQuestion('根据刚才的谈话，可以得知：', false), false);
});

test('a private reader can summarize the sole recent statement without changing its author', async (t) => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const scope = { subject: 'u', speaker: 'u', audience: ['u'], role: 'assistant' };
  const original = '方琳：这批蓝釉杯烧制时开裂了，我想改用低温重烧。';
  engine.write({ ...scope, at: 1000, id: 'cup', text: original, captureEpisodes: 'conversation' });
  const read = async (text, overrides = {}) => {
    const { result } = await selectMemory({
      engine, read: { ...scope, text, at: 2000, ...overrides },
      mind: true, reasoner: false, semantic: { model: 'test' },
    });
    return result.evidence?.map(row => row.text) ?? [];
  };
  for (const question of ['这段话的要点是什么？', '从这句话中，我们可以看出什么？',
    '请概括一下方琳刚才说的这段话', '方琳想表达什么？']) {
    assert.deepEqual(await read(question), [original], question);
  }
  for (const question of ['请概括一下邵冬说的这段话', '方琳的妹妹想表达什么？',
    '这段话里的取件码是多少？', '两个人是什么关系？', '今天上海会下雨吗？']) {
    assert.deepEqual(await read(question), [], question);
  }
  assert.deepEqual(await read('这段话的要点是什么？', { at: 2_000_000 }), []);
  assert.deepEqual(await read('这段话的要点是什么？', { subject: 'other', speaker: 'other', audience: ['other'] }), []);
  assert.deepEqual(await read('这段话的要点是什么？', { audience: ['u','guest'] }), []);
  engine.forget({ ...scope, at: 1500, id: 'erase', command: true });
  assert.deepEqual(await read('这段话的要点是什么？'), []);
});
