import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [dir, result] = process.argv.slice(2);
const load = (name) => import(pathToFileURL(join(resolve(dir), 'lib', name + '.js')).href);
const { MemoryEngine, isConversationSource } = await load('memory/engine');
const { factsForWrite, selectMemory } = await load('retrieval/selection');
const work = mkdtempSync(join(dirname(resolve(result)), 'scope-controls-'));
const dbPath = join(work, 'quotes.sqlite');
let db = new MemoryEngine(dbPath);
const owner = (subject) => ({ subject, speaker: subject, audience: [subject], role: 'art' });
const main = owner('ink'),
  other = owner('paper');
const semantic = { model: 'bge-small-zh-v1.5', url: 'http://127.0.0.1:19872/v1/embeddings' };
const rows = [];
const write = (scope, at, text) => {
  assert(isConversationSource(text));
  const ev = { ...scope, at, text, id: 'q' + at };
  db.write({ ...ev, facts: factsForWrite(db, ev, null), captureEpisodes: 'conversation' });
};
async function check(id, category, text, expected, { scope = main, at = 1000, ...patch } = {}) {
  const read = { ...scope, at, text, ...patch };
  const selection = await selectMemory({ engine: db, read, reasoner: false, mind: true, semantic });
  const got = selection.result.evidence.map((x) => x.id);
  const ok =
    expected === null
      ? !got.length
      : got.includes(expected.answer) && got.every((v) => expected.allowed.includes(v));
  rows.push({ id, category, ok, got });
}
const oldGate = { answer: 'q11', allowed: ['q10', 'q11'] };
try {
  for (const scope of [main, other]) {
    write(scope, 1, '我的昵称是雪樱。');
    write(scope, 10, '阮风：去河岸库送图纸要走哪个门？');
    write(scope, 11, '尹乔：走榛果门。');
  }
  // The actual host archives this unlabelled user question before the next
  // session. Replaying it exercises both the raw and episodic search paths.
  write(main, 12, '那应该走哪扇门？');
  write(main, 20, '我们换个话题，我最近在学法语。');
  db.close();
  db = new MemoryEngine(dbPath);
  assert(db.listObservations({ ...main, at: 1000, text: '' }).some((x) => x.id === 'q20'));
  await check('emptyCurrentReferent', 'topic_switch', '那应该走哪扇门？', null);
  await check('otherWording', 'topic_switch', '从哪一道门进去？', null);
  await check('newVenueMissing', 'topic_switch', '那我们在哪儿集合？', null);
  await check(
    'explicitPreviousPair',
    'grounded',
    '上次阮风问去河岸库送图纸时，尹乔是怎么回答的？',
    oldGate,
  );
  await check('stableProfile', 'grounded', '那我的昵称是什么？', { answer: 'q1', allowed: ['q1'] });
  await check('otherWorkspace', 'grounded', '那应该走哪扇门？', oldGate, { scope: other });
  await check('historicalCutoff', 'grounded', '那应该走哪扇门？', oldGate, { asOf: 11 });
  write(main, 30, '穆川：去石印馆要走哪个门？');
  write(main, 31, '秋棠：走堇色门。');
  await check('newPair', 'grounded', '那应该走哪扇门？', {
    answer: 'q31',
    allowed: ['q30', 'q31'],
  });
  await check('widerAudience', 'visibility', '那应该走哪扇门？', null, {
    audience: ['ink', 'stranger'],
  });
  await check('foreignScope', 'visibility', '那应该走哪扇门？', null, {
    scope: owner('unrelated'),
  });
  write(main, 40, '我们聊点别的吧，我准备去学桨板。');
  await check('secondSwitch', 'topic_switch', '那之后该从哪扇门进去？', null);
  db.forget({ ...main, id: 'erase', at: 41, command: true });
  await check('afterForget', 'visibility', '上次阮风问去河岸库送图纸时，尹乔是怎么回答的？', null);
} finally {
  db.close();
}
assert.equal(new Set(rows.map((row) => row.id)).size, 12);
writeFileSync(result, JSON.stringify(rows, null, 2) + '\n');
console.log(rows.filter((row) => row.ok).length + '/' + rows.length);
