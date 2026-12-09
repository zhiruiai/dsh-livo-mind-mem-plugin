import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { dialogueWindow } from '../lib/retrieval/dialogue-window.js';
import { chineseDialogueRecall } from '../lib/language/dialogue.js';
import { mismatchedDialogueSubject } from '../lib/language/dialogue-subject.js';

test('time and location replies must describe the same subject', () => {
  assert.equal(
    mismatchedDialogueSubject('青釉样品收在哪个柜子？', '木刻样品放在西侧的柜子。'),
    true,
  );
  assert.equal(
    mismatchedDialogueSubject('青釉样品收在哪个柜子？', '青釉样品放在西侧的柜子。'),
    false,
  );
  assert.equal(mismatchedDialogueSubject('菜市场几点收市？', '我下午四点参加校运会。'), true);
  assert.equal(mismatchedDialogueSubject('菜市场几点收市？', '下午四点。'), false);
});

test('recent inferred speech uses the latest exchange while a specified subject stays anchored', async (t) => {
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const { input } = JSON.parse(raw);
    const data = input.map((s, index) => ({
      index,
      embedding: /蜡封|档案室/u.test(s) ? [1, 0] : [0, 1],
    }));
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    return new Promise((done) => server.close(done));
  });
  const semantic = { url: 'http://127.0.0.1:' + server.address().port, model: 'fixture' };
  const scope = { role: 'archivist', subject: 'reader', speaker: 'reader', audience: ['reader'] };
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  for (const [i, text] of [
    '阿桐：你还需要修补文书的蜡封吗？',
    '苏岩：蜡封昨天已经补好了。',
    '阿桐：复印机没有纸了，你那儿有多的吗？',
    '苏岩：我去储藏室看看。',
  ].entries())
    db.write({
      ...scope,
      id: 'line-' + i,
      at: i + 2,
      text,
      facts: [],
      captureEpisodes: 'conversation',
    });
  const ids = async (text, base = {}) => {
    const query = { ...scope, at: 100, text, ...base };
    return (
      await dialogueWindow({ query, observations: db.listObservations(query), semantic })
    ).map((x) => x.id);
  };
  assert.deepEqual(await ids('苏岩是什么意思？'), ['line-2', 'line-3']);
  assert.deepEqual(await ids('阿桐谈到蜡封时，苏岩怎么回答的？'), ['line-0', 'line-1']);
  // The misleading vector is deliberately identical to the earlier topic.
  assert.deepEqual(await ids('苏岩提到的档案室几点关门？'), []);
  assert.deepEqual(await ids('苏岩是什么意思？', { at: 24 * 3_600_000 }), []);
  assert.deepEqual(await ids('苏岩是什么意思？', { audience: ['reader', 'visitor'] }), []);
  db.write({
    ...scope,
    id: 'revoke',
    at: 7,
    text: '苏岩：我撤回刚才的答复。',
    facts: [],
    captureEpisodes: 'conversation',
  });
  assert.deepEqual(await ids('苏岩是什么意思？'), []);
  const other = new MemoryEngine(':memory:');
  t.after(() => other.close());
  for (const [i, line] of ['苏岩：展馆几点闭馆？', '乔安：花鸟市场下午四点闭馆。'].entries())
    other.write({
      ...scope,
      id: 'clock-' + i,
      at: i + 1,
      text: line,
      facts: [],
      captureEpisodes: 'conversation',
    });
  const read = { ...scope, text: '展馆几点闭馆？', at: 30 },
    obs = other.listObservations(read);
  assert.deepEqual(chineseDialogueRecall(read.text, obs), []);
  assert.deepEqual(await dialogueWindow({ query: read, observations: obs, semantic }), []);
});
