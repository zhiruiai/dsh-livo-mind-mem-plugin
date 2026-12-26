import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryEngine } from '../lib/memory/engine.js';
import { rankPassages } from '../lib/retrieval/passage-recall.js';

const q = '今天收工，蓝色背包送到哪家修理铺了？';
const notes = [
  '展馆值班有两套装备，看前厅的戴黄色帽子，看后门的背蓝色背包。',
  '昨天看前厅的是小丘，看后门的是小廖。',
  '今天小丘和小廖对调了岗位，装备还是跟着岗位走。',
  '收工大家把各自的装备送修了，小丘去了南门那家，小廖去了东街那家。',
];

test('only an unambiguous reciprocal swap may link the previous day’s roster', async (t) => {
  const scope = { role: 'desk', subject: 'u', speaker: 'u', audience: ['u'] };
  const semantic = { url: 'http://127.0.0.1:8889', model: 'fixture' };
  t.mock.method(globalThis, 'fetch', async (_, { body }) =>
    Response.json({
      data: JSON.parse(body).input.map((s, index) => ({
        index,
        embedding: s === q || s === notes[0] ? [1, 0] : s === notes[3] ? [0.93, 0.32] : [0, 1],
      })),
    }),
  );
  async function read(lines, excluded = false) {
    const engine = new MemoryEngine(':memory:');
    try {
      for (const [i, text] of lines.entries())
        engine.write({
          ...scope,
          at: i + 1,
          text,
          id: 'n' + i,
          captureEpisodes: 'conversation',
          facts: [],
        });
      const read = { ...scope, text: q, at: 32 };
      const prior = engine.listObservations(read, 'passage').find((s) => s.value === lines[1]);
      const evidence = await rankPassages({
        engine,
        read,
        semantic,
        expand: true,
        excludedKeys: excluded ? new Set([prior.key]) : undefined,
      });
      return evidence.map((e) => e.text);
    } finally {
      engine.close();
    }
  }
  assert.deepEqual(new Set(await read(notes)), new Set(notes));
  for (const prior of [
    notes[1].replace('昨天', '前天'),
    notes[1].replace('小丘', '小程'),
    notes[1].replace('前厅', '后门'),
    notes[1].replace('昨天', '昨天可能'),
  ]) {
    assert.ok(!(await read(notes.with(1, prior))).includes(prior));
  }
  assert.ok(!(await read(notes, true)).includes(notes[1]));
  assert.ok(!(await read([...notes, '之前那条作废了。'])).includes(notes[1]));
  assert.ok(!(await read([...notes, '昨天看前厅的是小廖，看后门的是小丘。'])).includes(notes[1]));
});
