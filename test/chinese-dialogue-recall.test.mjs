import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { MemoryEngine, isConversationSource } from '../lib/memory/engine.js';
import { factsForTurn, factsForWrite, selectMemory } from '../lib/retrieval/selection.js';
import { responseContext } from '../lib/harness/plugin.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';
import { speechReference } from '../lib/language/dialogue.js';

const scope = { role: 'personal', speaker: 'reader', subject: 'reader', audience: ['reader'] };
function write(db, id, at, text, other = {}) {
  const input = { ...scope, ...other, id, at, text };
  db.write({ ...input, facts: factsForWrite(db, input, null), captureEpisodes: 'conversation' });
}
async function query(db, text, read = {}, options = {}) {
  const hit = await selectMemory({
    engine: db,
    read: { ...scope, at: 300000, text, ...read },
    mind: true,
    reasoner: false,
    ...options,
  });
  const context = responseContext(hit.result, hit.plan, new Set(), hit.states, text);
  return {
    hit: hit.result,
    ids: (context?.evidence ?? context?.items?.flatMap((item) => item.evidence ?? []) ?? []).map(
      (e) => e.id,
    ),
    shown: renderMemoryContext(context, text),
  };
}

test('a recent attributed question can be quoted and interpreted as speech', async (t) => {
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  write(db, 'paper', 10, '简宁：刻版纸只剩最后两张了。');
  write(db, 'react', 20, '许桐：难道刻版纸还能等到明天再买吗？');
  const original = await query(db, '许桐刚才说了什么？');
  assert.equal(original.hit.reason, 'speaker_quote');
  assert.deepEqual(original.ids, ['react']);
  assert.match(original.shown, /难道刻版纸还能等到明天再买吗/u);
  for (const text of ['许桐这句话是什么意思？', '第二个说话人是什么意思？', '第二个人的意思是：']) {
    const interpreted = await query(db, text);
    assert.deepEqual(interpreted.ids, ['paper', 'react']);
    assert.equal(interpreted.hit.value, null);
  }
  for (const text of ['蒋帆刚才说了什么？', '许桐说纸张多少钱？', '许桐这句话允许我转发吗？'])
    assert.deepEqual((await query(db, text)).ids, []);
  assert.deepEqual((await query(db, '许桐这句话是什么意思？', { subject: 'other' })).ids, []);
  assert.deepEqual((await query(db, '许桐这句话是什么意思？', { at: 86400000 })).ids, []);
  write(db, 'revoke', 30, '许桐：我撤回刚才的答复。');
  assert.deepEqual((await query(db, '许桐刚才说了什么？')).ids, []);
  write(db, 'later', 50, '简宁：湖边明早开放。');
  write(db, 'new-topic', 60, '许桐：你听说新来的鼓手了吗？');
  assert.deepEqual((await query(db, '许桐这句话是什么意思？')).ids, ['new-topic']);
});

test('a named reply resolves a concrete question over a small private conversation', async (t) => {
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  write(db, 'ask', 10, '梅溪：布展的画架几点送到？');
  write(db, 'reply', 20, '店长：下午四点送到。');
  write(db, 'unrelated', 30, '梅溪：大家明早一起出发。');
  for (const text of ['上次聊布展的画架，店长说几点送到？', '画架几点送到？']) {
    const r = await query(db, text);
    assert.deepEqual(r.ids, ['reply']);
    assert.match(r.shown, /下午四点/u);
  }
  for (const read of [
    { audience: ['reader', 'other'] },
    { subject: 'other', audience: ['other'] },
    { at: 15 },
  ])
    assert.ok(!(await query(db, '画架几点送到？', read)).ids.includes('reply'));
  assert.ok(!(await query(db, '不要参考以前的记录，画架几点送到？')).ids.includes('reply'));
  write(db, 'retracted', 40, '店长撤回了刚才关于画架的答复。');
  assert.deepEqual((await query(db, '店长说画架几点送到？')).ids, []);
});

test('a source-backed follow-up does not hide the named utterance', async (t) => {
  for (const [intermediate, matches] of [
    ['竹岚问画展门票时，陆桐让她走哪个门？', true],
    ['竹岚问蛋糕时，陆桐选了什么口味？', false],
    ['竹岚问附件里的画展门票时，陆桐让她走哪个门？', false],
    ['刚才的问题我说错了。', false],
    ['我收回刚才关于画展门票的说法。', false],
  ]) {
    const db = new MemoryEngine(':memory:');
    try {
      write(db,'ask',11,'竹岚：画展门票到哪个门领取？');
      write(db,'reply',14,'陆桐：画展门票去南厅的金桂门领取。');
      write(db,'followup',18,intermediate);
      assert.ok(db.listObservations({...scope,at:30}).some(v=>v.id==='followup'), intermediate);
      for (const text of ['陆桐刚才说了什么？', '请复述陆桐刚才讲的话。']) {
        const got = await query(db, text);
        assert.deepEqual(got.ids, matches ? ['reply'] : [], intermediate);
      }
      if (matches)
        assert.deepEqual((await query(db, '竹岚刚才说了什么？')).ids, ['ask']);
    } finally { db.close(); }
  }
});

test('a recent quote request identifies exactly one speaker and one utterance', () => {
  const questions = [
    '把陆桐刚才说的话重复一遍。', '请复述陆桐刚才讲的话。', '请问，陆桐的原话是什么？',
    '陆桐刚才的原句是怎样的?', '陆桐怎么说来着？', '陆桐刚刚讲了什么?',
  ];
  for (const q of questions)
    assert.deepEqual(speechReference(q), {name:'陆桐',meaning:false,explicit:true}, q);
  for (const q of ['请复述整段对话。', '转发陆桐的原话给大家。', '请复述陆桐和竹岚的整段话。','陆桐的原话是什么？然后发给小文。'])
    assert.equal(speechReference(q), undefined, q);
});

test('questions in an opted-in dialogue can locate an elliptical answer but cannot serve as its evidence', async (t) => {
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  const text = '师傅：这批青釉样品要多少天？';
  assert.ok(isConversationSource(text));
  write(db, 'ask', 1, text);
  write(db, 'reply', 2, '窑工：得等三天。');
  assert.deepEqual((await query(db, '那次谈到青釉样品，窑工回答要多少天？')).ids, ['reply']);
  assert.ok(!isConversationSource('技术员：口令是多少？'));
  write(db, 'second', 3, '师傅：这批青釉样品要多少天？');
  write(db, 'other', 4, '窑工：要等五天。');
  const ambiguous = await query(db, '那次青釉样品，窑工回答要多少天？');
  assert.equal(ambiguous.hit.action, 'clarify');
  assert.deepEqual(ambiguous.ids, []);
  db.forget({ ...scope, key: '*', id: 'forget', at: 5 });
  assert.deepEqual((await query(db, '那次青釉样品，窑工回答要多少天？')).ids, []);
});

test('a reference to one conversation can summarize two speakers without disclosing other sessions', async (t) => {
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  write(db, 'mom', 11, '妈妈：周日下午我陪你去游泳。');
  write(db, 'son', 13, '儿子：那我带毛巾和泳镜。');
  assert.deepEqual((await query(db, '根据这段对话，可以知道什么？')).ids, ['mom', 'son']);
  assert.deepEqual((await query(db, '根据这段对话，图书馆几点关门？')).ids, []);
  write(db, 'new', 200000, '姐姐：滑雪场下午才开放。');
  assert.deepEqual((await query(db, '根据这段对话，可以知道什么？')).ids, []);
});

test('a short native fact setting or a withdrawn relationship has priority over a dialogue', async (t) => {
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  for (const heading of ['时区', '计划', '偏好']) {
    const fact = { key: heading, value: '公开课', kind: 'fact', mode: 'explicit' };
    assert.deepEqual(factsForTurn(heading + '：公开课', null, [fact]), [fact]);
  }
  write(db, 'pair', 3, '我叫陶然，沈岸是我的搭档。');
  write(db, 'statement', 4, '沈岸：我一直是陶然的搭档。');
  write(db, 'withdraw', 5, '我和沈岸已经不是搭档了。');
  const denied = await query(db, '沈岸是谁的搭档？');
  assert.equal(denied.hit.reason, 'conflicting_evidence');
  assert.deepEqual(denied.ids, []);
});

test('close unrelated turns and single questions do not create a dialogue summary', async (t) => {
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  write(db, 'q', 5, '赵姨：菜市场几点收摊？');
  write(db, 'other', 6, '老师：下午四点开始校运会。');
  assert.deepEqual((await query(db, '根据这段对话，可以知道什么？')).ids, []);
  assert.deepEqual((await query(db, '菜市场几点收摊？')).ids, []);
});

test('a named opinion and topic can identify the speaker’s own answer in a small archive', async (t) => {
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  write(db, 'clerk', 5, '周姐：我觉得防水背包太重。');
  write(db, 'customer', 6, '林姐：我喜欢防水背包。');
  const answer = await query(db, '周姐对防水背包有什么看法？');
  assert.deepEqual(answer.ids, ['clerk']);
  assert.match(answer.shown, /太重/u);
});

test('a dialogue correction is attributed to its subject and speaker', async (t) => {
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  write(db, 'when', 10, '梅姐：东河会馆几点开门？');
  write(db, 'start', 20, '苏姐：下午三点开门。');
  write(db, 'poster', 30, '店长：前面说错了，画架下午五点到。');
  const ask = '苏姐说东河会馆几点开门？';
  assert.deepEqual((await query(db, ask)).ids, ['start']);
  write(db, 'own-poster', 40, '苏姐：前面说错了，画架其实是下午六点到。');
  assert.deepEqual((await query(db, ask)).ids, ['start']);
  write(db, 'correct', 50, '苏姐：更正一下，东河会馆改为下午五点开门。');
  const changed = await query(db, ask);
  assert.deepEqual(changed.ids, ['correct']);
  assert.match(changed.shown, /下午五点开门/u);
  write(db, 'withdraw-correct', 60, '苏姐：我收回刚才的答复。');
  assert.deepEqual((await query(db, ask)).ids, []);
});

test('the latest unstructured correction remains eligible as a cited answer', async (t) => {
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  write(db, 'time', 1, '领队：市图书馆几点开门？');
  write(db, 'old', 2, '馆员：八点开门。');
  write(db, 'update', 3, '馆员：更正一下。市图书馆九点开门。');
  const r = await query(db, '馆员说的市图书馆几点开门？');
  assert.equal(r.hit.reason, 'passage_recall');
  assert.deepEqual(r.ids, ['update']);
});

test('semantic dialogue recall returns the antecedent and its reply only in their authorized scene', async (t) => {
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const { input } = JSON.parse(raw);
    const data = input.map((text, index) => ({
      index,
      embedding: /图书馆|时区|年鉴/u.test(text) ? [0, 1] : [1, 0],
    }));
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); return new Promise(done => server.close(done)); });
  const semantic = { url: 'http://127.0.0.1:' + server.address().port, model: 'local-fixture' };
  write(db, 'request', 10, '阿桐：你明天能来看一下那块展板吗？');
  write(db, 'reply', 20, '明远：我还在赶稿，下午才有空。');
  const text = '明远是什么意思？';
  assert.deepEqual((await query(db, '蒋帆刚才说了什么？', {}, { semantic })).ids, []);
  assert.deepEqual((await query(db, '明远刚才说了什么？', {}, { semantic })).ids, ['reply']);
  const selected = await query(db, text, {}, { semantic });
  assert.deepEqual(selected.ids, ['request', 'reply']);
  assert.match(selected.shown, /阿桐.*展板/su);
  assert.match(selected.shown, /明远.*赶稿/su);
  for (const [question, scope] of [
    ['明远提到的图书馆几点关门？', {}], ['我的时区是什么？', {}],
    [text, { at: 15 }], [text, { audience: ['reader', 'friend'] }],
    [text, { subject: 'friend', audience: ['friend'] }],
    ['他们是什么意思？', { at: 86_400_000 }],
  ]) assert.deepEqual((await query(db, question, scope, { semantic })).ids, [], JSON.stringify([question, scope]));
  write(db, 'retracted', 30, '明远：我撤回刚才的答复。');
  assert.deepEqual((await query(db, text, {}, { semantic })).ids, []);
  const mixed = new MemoryEngine(':memory:');
  t.after(() => mixed.close());
  write(mixed, 'unanswered', 10, '程师傅：图书馆几点关门？');
  write(mixed, 'irrelevant', 20, '安师傅：下午四点开始校运会。');
  assert.deepEqual((await query(mixed, '图书馆几点关门？', {}, { semantic })).ids, []);
  const exchange = new MemoryEngine(':memory:');
  t.after(() => exchange.close());
  write(exchange, 'preceding', 10, '杨老师：怎么今天又这么晚了？');
  write(exchange, 'grounded', 20, '程祯：我这两周都在校对年鉴。');
  assert.deepEqual((await query(exchange, '谁在校对年鉴？', {}, { semantic })).ids, ['preceding', 'grounded']);
});
