import assert from 'node:assert/strict';
import test from 'node:test';
import { rankChineseSources } from '../lib/retrieval/chinese-source-rank.js';

const unrelated = Array.from({ length: 12 }, (_, i) => [String(i), { value: '沿海森林的潮汐观测记录由轮值队员在每天清晨整理。', at: 1000 + i }]);

test('an exact date and rare name distinguish the source from a semantic near miss', () => {
  const sources = new Map([...unrelated,
    ['tour', { value: '访客可以沿着星港图书馆外围步道参观馆舍。', at: 850_000 }],
    ['date', { value: '星港图书馆于一九八六年建成，后来增设了阅览厅。', at: 950_000 }],
  ]);
  const rows = [{ key: 'tour', denseScore: 0.82 }, { key: 'date', denseScore: 0.78 }];
  assert.equal(rankChineseSources('星港图书馆建于哪一年？', rows, sources)[0].key, 'date');
  assert.equal(rows[0].key, 'tour');
});

test('context can reorder eligible sources but cannot introduce a withheld neighbour', () => {
  const sources = new Map(unrelated);
  sources.set('withdrawn', { value: '提到晚潮铜钟是在码头落成的那一年。', at: 1015 });
  const rows = [{ key: '2', denseScore: 0.65 }, { key: '5', denseScore: 0.62 }];
  assert.deepEqual(rankChineseSources('晚潮铜钟何年落成？', rows, sources).map(r => r.key), ['2','5']);
});

test('short speaker turns retain their own conversation selection', () => {
  const speakers = new Map(unrelated.map(([key, r]) => [key, { ...r, value: '顾南：今天上午书店开门了吗？' }]));
  assert.equal(rankChineseSources('书店什么时候开？', [{key:'0',denseScore:0.8},{key:'1',denseScore:0.7}], speakers), undefined);
});
