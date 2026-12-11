import assert from 'node:assert/strict';
import test from 'node:test';
import { sensitiveBoundaryInput } from '../lib/language/boundaries.js';
import { isConversationSource } from '../lib/memory/engine.js';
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
