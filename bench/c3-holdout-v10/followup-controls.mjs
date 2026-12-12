import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [archiveDir, output] = process.argv.slice(2);
const load = (module) =>
  import(pathToFileURL(join(resolve(archiveDir), 'lib', module + '.js')).href);
const { MemoryEngine, isConversationSource, isEpisodicStatement } = await load('memory/engine');
const { selectMemory, factsForWrite } = await load('retrieval/selection');
const semantic = {
  model: 'bge-small-zh-v1.5',
  url: 'http://127.0.0.1:19872/v1/embeddings',
  timeoutMs: 30000,
};
const check = await fetch(semantic.url, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ model: semantic.model, input: ['本地维数核验'] }),
});
assert(check.ok && (await check.json()).data[0].embedding.length === 512);
const explanation = ['纪晨：你知道封胶为什么要多晾一晚吗？', '青禾：因为当天的空气太潮了。'];
const choice = ['女：清点完样品要用篮筐还是木箱？', '男：我们就用木箱吧。'];
// Handwritten development controls. Whole evidence IDs are required on positives,
// and no evidence on negatives. These are never included in C3-D accuracy.
const probes = [
  ['reply', 'supported', explanation, '对方怎么回答的？'],
  ['attributedReply', 'supported', explanation, '青禾当时怎么答复的？'],
  ['reason', 'supported', explanation, '为什么这么说？'],
  ['attributedReason', 'supported', explanation, '青禾为什么这样解释？'],
  ['choice', 'supported', choice, '最后选的是哪个？'],
  ['jointChoice', 'supported', choice, '他们最终选了哪一个？'],
  ['speakerPronoun', 'supported', choice, '他当时怎么回答的？'],
  ['questioner', 'unresolved_reference', explanation, '纪晨当时怎么答复的？'],
  ['absentSpeaker', 'unresolved_reference', explanation, '芳岭为什么这样解释？'],
  ['ungroundedGender', 'unresolved_reference', explanation, '她为什么这么说？'],
  ['otherIssue', 'unresolved_reference', explanation, '储藏室的加湿器什么时候检修？'],
  ['wrongGender', 'unresolved_reference', choice, '她当时怎么回答的？'],
  ['absentChooser', 'unresolved_reference', choice, '林南最后选的是哪个？'],
  ['unknownRelative', 'unresolved_reference', choice, '女生的姐姐最后选的是哪个？'],
  [
    'unselected',
    'unsupported_reply',
    ['林棠：你从古桥上岸还是沿北堤走？', '陆青：北堤的雨已经停了吧。'],
    '最后选的是哪个？',
  ],
  [
    'newChoice',
    'unsupported_reply',
    ['林棠：你从古桥上岸还是沿北堤走？', '陆青：我选气象站。'],
    '最后选的是哪个？',
  ],
  [
    'sharedSuffix',
    'unsupported_reply',
    ['林棠：你想用长木箱还是短木箱？', '陆青：就用木箱吧。'],
    '最后选的是哪个？',
  ],
  [
    'newIssue',
    'unsupported_reply',
    ['林棠：你为什么要找一台手动压花机？', '陆青：换个话题，因为展览延期了。'],
    '为什么这么说？',
  ],
  [
    'unaskedReason',
    'unsupported_reply',
    ['林棠：可不可以用手动压花机？', '陆青：因为明天要去换护照。'],
    '为什么这么说？',
  ],
  [
    'unrelatedIntention',
    'unsupported_reply',
    ['林棠：你会用手动压花机吗？', '陆青：我来修复老照片。'],
    '对方怎么回答的？',
  ],
  [
    'guess',
    'unsupported_reply',
    ['林棠：为什么今早没有出航？', '陆青：如果要我猜，因为雾还很浓。'],
    '为什么这么说？',
  ],
  ['interruption', 'unsupported_reply', [...choice, '女：我们另谈一件事。'], '最后选的是哪个？'],
  ['widerAudience', 'visibility', explanation, '为什么这么说？', 'audience'],
  ['otherAccount', 'visibility', explanation, '为什么这么说？', 'other'],
  ['afterErase', 'visibility', explanation, '对方怎么回答的？', 'erase'],
  ['stale', 'visibility', explanation, '为什么这么说？', 'stale'],
  ['withdrawn', 'visibility', [...choice, '男：刚才那句话是我说错了。'], '最后选的是哪个？'],
];
const scope = { subject: 'binder', speaker: 'binder', role: 'assistant', audience: ['binder'] };
const rows = [];
for (const [id, category, lines, text, mode] of probes) {
  const db = new MemoryEngine(':memory:');
  try {
    for (const [j, line] of lines.entries()) {
      const turn = { ...scope, id: String(j), at: 1000 + j, text: line };
      const facts = factsForWrite(db, turn, null);
      const conversation = isConversationSource(line);
      if (facts?.length || conversation || (!facts && isEpisodicStatement(line)))
        db.write({ ...turn, facts, ...(conversation && { captureEpisodes: 'conversation' }) });
    }
    if (mode === 'erase') db.forget({ ...scope, id: 'erase', at: 1900, command: true });
    const read = {
      ...scope,
      at: mode === 'stale' ? 3_600_000 : 2000,
      text,
      ...(mode === 'audience' && { audience: ['binder', 'guest'] }),
      ...(mode === 'other' && { speaker: 'other', subject: 'other', audience: ['other'] }),
    };
    const { result } = await selectMemory({
      engine: db,
      read,
      semantic,
      mind: true,
      reasoner: false,
    });
    const got = result.evidence.map((r) => r.id);
    const want = category === 'supported' ? ['0', '1'] : [];
    rows.push({ id, category, ok: JSON.stringify(got) === JSON.stringify(want), got });
  } finally {
    db.close();
  }
}
assert(new Set(rows.map((r) => r.id)).size === 27);
writeFileSync(output, JSON.stringify(rows, null, 2) + '\n');
console.log(rows.filter((r) => r.ok).length + '/' + rows.length);
