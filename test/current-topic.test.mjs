import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { MemoryEngine, isConversationSource } from '../lib/memory/engine.js';
import { factsForWrite, selectMemory } from '../lib/retrieval/selection.js';

test('a committed topic switch bounds subsequent implicit lookup across restarts and scopes', async (t) => {
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const data = JSON.parse(body).input.map((_, index) => ({ index, embedding: [1, 0] }));
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    return new Promise((done) => server.close(done));
  });
  const semantic = { model: 'fixture', url: 'http://127.0.0.1:' + server.address().port };
  const dir = mkdtempSync(join(tmpdir(), 'dsh-current-topic-'));
  const path = join(dir, 'memory.sqlite');
  let db = new MemoryEngine(path);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const owner = (name) => ({ role: 'archive', subject: name, speaker: name, audience: [name] });
  const scope = owner('paper'),
    other = owner('other');
  const write = (at, text, who = scope) => {
    assert(isConversationSource(text), text);
    const row = { ...who, at, text, id: String(at) };
    db.write({ ...row, facts: factsForWrite(db, row, null), captureEpisodes: 'conversation' });
  };
  const quote = async (text, who = scope, view = {}) => {
    const read = { ...who, text, at: 10000, ...view };
    const { result } = await selectMemory({
      engine: db,
      read,
      semantic,
      reasoner: false,
      mind: true,
    });
    return result.evidence.map((r) => r.text);
  };
  const older = ['严禾：木版工坊要走哪个门？', '许映：走木棉门。'];
  for (const target of [scope, other]) older.forEach((s, i) => write(10 + i, s, target));
  write(1, '我的昵称是雪樱。');
  const before = await quote('那应该走哪扇门？');
  assert(
    before.some((s) => s.includes('木棉门')),
    before.join('/'),
  );
  write(20, '我们换个话题，我最近在学装裱。');
  db.close();
  db = new MemoryEngine(path);
  assert(db.listObservations({ ...scope, at: 10000, text: '' }).some((r) => r.id === '20'));
  assert.deepEqual(await quote('那应该走哪扇门？'), []);
  assert.deepEqual(await quote('从哪一道门进去？'), []);
  assert.deepEqual(await quote('那我们在哪儿集合？'), []);
  assert((await quote('那应该走哪扇门？', other)).some((s) => s.includes('木棉门')));
  assert((await quote('那应该走哪扇门？', scope, { asOf: 11 })).some((s) => s.includes('木棉门')));
  const historical = await quote('上次严禾问木版工坊的门时，许映是怎么回答的？');
  assert(
    historical.some((s) => s.includes('木棉门')),
    historical.join('/'),
  );
  assert((await quote('那我的昵称是什么？')).some((s) => s.includes('雪樱')));
  write(30, '小逢：去墨拓馆要走哪个门？');
  write(31, '黎泠：走芦苇门。');
  const current = await quote('那应该走哪扇门？');
  assert(
    current.some((s) => s.includes('芦苇门')),
    current.join('/'),
  );
  assert(current.every((s) => !s.includes('木棉') && !s.includes('木版工坊')));
  assert.deepEqual(await quote('那应该走哪扇门？', scope, { audience: ['paper', 'visitor'] }), []);
  write(40, '我们聊点别的吧，我准备去学桨板。');
  assert.deepEqual(await quote('那之后该从哪扇门进去？'), []);
});

test('only an actual topic switch scopes sources, and a same-message concrete answer remains usable', async (t) => {
  const { currentTopic, needsCurrentTopic } = await import('../lib/retrieval/current-topic.js');
  for (const text of ['那我几点出发？', '所以应该用哪张？', '选哪一个？', '我们在哪里集合？'])
    assert(needsCurrentTopic(text), text);
  for (const text of [
    '那回到上次的春鹭展，入口在哪里？',
    '梁菱当时说小站几点关闭？',
    '那我的昵称是什么？',
    '那我喜欢什么样的茶？',
    '那纸艺馆几点关门？',
  ])
    assert.equal(needsCurrentTopic(text), false, text);
  const row = (value) => ({
    at: 22,
    id: 'turn',
    value,
    kind: 'observation',
    key: 'obs',
    linkedKeys: [],
  });
  for (const value of [
    '梁菱：我们换个话题。',
    '我们没有换话题。',
    '要不要换个话题？',
    '她说要换个话题。',
  ])
    assert.equal(currentTopic('那几点出发？', [row(value)]), undefined, value);
  assert.deepEqual(currentTopic('那几点出发？', [row('换个话题，早班船上午九点出发。')]).start, {
    at: 22,
    id: 'turn',
  });
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  const scope = { role: 'curator', subject: 'tu', speaker: 'tu', audience: ['tu'] };
  for (const [idx, text] of ['秦川：之前是三点开船。', '换个话题，早班船上午九点出发。'].entries())
    db.write({
      ...scope,
      id: String(idx),
      at: 20 + idx,
      text,
      facts: [],
      captureEpisodes: 'conversation',
    });
  const result = await selectMemory({
    engine: db,
    read: { ...scope, at: 22, text: '那几点出发？' },
    reasoner: false,
    mind: true,
  });
  assert(
    result.result.evidence.some((r) => r.text.includes('九点')),
    JSON.stringify(result.result),
  );
  assert(result.result.evidence.every((r) => !r.text.includes('三点')));
  for (const request of [
    { mind: false },
    { mind: true, semantic: { observationSearch: false } },
    { mind: true, scope: { audience: ['tu', 'visitor'] } },
    { mind: true, scope: { speaker: 'visitor' } },
  ]) {
    const { scope: override, ...options } = request;
    const admission = await selectMemory({
      engine: db,
      read: { ...scope, ...override, at: 22, text: '那几点出发？' },
      reasoner: false,
      ...options,
    });
    assert.notEqual(admission.result.reason, 'passage_recall', JSON.stringify(request));
  }
});
