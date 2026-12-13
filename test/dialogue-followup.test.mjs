import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory, factsForWrite } from '../lib/retrieval/selection.js';

const scope = { subject: 'binder', speaker: 'binder', role: 'assistant', audience: ['binder'] };
// No reachable vector/reader service: attribution and turn structure must
// support these quotes without a semantic similarity tie-breaking the answer.
const semantic = { model: 'offline', url: 'http://127.0.0.1:1/v1/embeddings', timeoutMs: 500 };
const write = (db, rows) => rows.forEach((text, n) => {
  const event = { ...scope, text, at: 1000 + n, id: String(n) };
  db.write({ ...event, facts: factsForWrite(db, event, null), captureEpisodes: 'conversation' });
});
async function quotes(db, text, changes = {}) {
  const read = { ...scope, at: 2000, text, ...changes };
  const {result} = await selectMemory({engine: db, read, semantic, mind: true, reasoner: false});
  return result.evidence.map((row) => row.id);
}
const choosing = ['女：清点完样品要用篮筐还是木箱？', '男：我们就用木箱吧。'];
const explaining = ['纪晨：你知道封胶为什么要多晾一晚吗？','青禾：因为当天的空气太潮了。'];

test('an elided follow-up quotes the question that supplies the purpose of the reply', async (t) => {
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  write(db, explaining);
  for (const text of ['对方怎么回答的？','青禾当时怎么答复的？','为什么这么说？','青禾为什么这样解释？']) {
    assert.deepEqual(await quotes(db, text), ['0','1'], text);
  }
  for (const text of ['纪晨当时怎么答复的？','芳岭为什么这样解释？','她为什么这么说？',
                      '储藏室的加湿器什么时候检修？']) {
    assert.deepEqual(await quotes(db, text), [], text);
  }
  assert.deepEqual(await quotes(db, '为什么这么说？', {audience: ['binder','guest']}), []);
  assert.deepEqual(await quotes(db, '为什么这么说？', {at: 3_600_000}), []);
  db.forget({...scope, id:'erase', at:1900, command:true});
  assert.deepEqual(await quotes(db, '对方怎么回答的？'), []);
});

test('a choice needs one actual selected alternative and the person who replied', async (t) => {
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  write(db, choosing);
  for (const text of ['最后选的是哪个？','他们最终选了哪一个？','他当时怎么回答的？']) {
    assert.deepEqual(await quotes(db, text), ['0','1'], text);
  }
  for (const text of ['她当时怎么回答的？','林南最后选的是哪个？','女生的姐姐最后选的是哪个？']) {
    assert.deepEqual(await quotes(db, text), [], text);
  }
  db.write({...scope, id:'revoke', at:1100, text:'男：刚才那句话是我说错了。',
            facts:[], captureEpisodes:'conversation'});
  assert.deepEqual(await quotes(db, '最后选的是哪个？'), []);
});

test('discontinuous, ambiguous, hypothetical and unselected exchanges do not resolve an ellipsis', async () => {
  for (const [rows, question] of [
    [['林棠：你从古桥上岸还是沿北堤走？','陆青：北堤的雨已经停了吧。'],'最后选的是哪个？'],
    [['林棠：你从古桥上岸还是沿北堤走？','陆青：我选气象站。'],'最后选的是哪个？'],
    [['林棠：你想用长木箱还是短木箱？','陆青：就用木箱吧。'],'最后选的是哪个？'],
    [['林棠：你为什么要找一台手动压花机？','陆青：换个话题，因为展览延期了。'],'为什么这么说？'],
    [['林棠：可不可以用手动压花机？','陆青：因为明天要去换护照。'],'为什么这么说？'],
    [['林棠：你会用手动压花机吗？','陆青：我来修复老照片。'],'对方怎么回答的？'],
    [['林棠：为什么今早没有出航？','陆青：如果要我猜，因为雾还很浓。'],'为什么这么说？'],
    [[...choosing, '女：我们另谈一件事。'],'最后选的是哪个？'],
  ]) {
    const db = new MemoryEngine(':memory:');
    try {
      write(db, rows);
      assert.deepEqual(await quotes(db, question), [], rows.join(' / '));
    } finally {
      db.close();
    }
  }
});
