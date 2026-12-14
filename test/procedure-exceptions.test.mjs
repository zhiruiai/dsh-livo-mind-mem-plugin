import assert from 'node:assert/strict';
import test from 'node:test';
import { procedureException } from '../lib/language/procedure-exceptions.js';
import { conditionalRecord } from '../lib/language/conditional-record.js';
import { MemoryEngine } from '../lib/memory/engine.js';

const base = { at: 1, value: '青竹项目组的展板通常由我送到陈列馆。' };
const exception = { at: 2, value: '如果陈列馆正在装修，展板就改送到二楼的样品间。' };
const query = '陈列馆今天正在装修，我带着青竹的展板该送到哪里？';

test('a destination change joins two private sources without losing location qualifiers', (t) => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const owner = { role: 'project', subject: 'owner', speaker: 'owner', audience: ['owner'] };
  for (const { at, value } of [base, exception])
    assert.equal(
      engine.write({
        ...owner,
        id: 'source-' + at,
        at,
        text: value,
        captureEpisodes: 'conversation',
      }).stored,
      1,
    );
  const rows = engine.listObservations({ ...owner, at: 4 });
  assert.deepEqual(procedureException(query, rows), {
    answer: '二楼的样品间',
    evidence: rows,
    anchors: ['展板', '陈列馆'],
  });
  assert.equal(
    procedureException(query, engine.listObservations({ ...owner, at: 4, asOf: 1 })),
    undefined,
  );
  assert.equal(procedureException(query, [exception]), undefined);
});

test('a previous lookup is not a reassignment; the result is independent of input order', () => {
  const a = { at: 8, value: '图册一般放在阅览室。' };
  const b = { at: 4, value: '若阅览室闭馆，图册改放前厅的书柜。' };
  const q = '今天阅览室已经闭馆了，图册应该放在哪里？';
  const prior = { at: 9, value: q };
  for (const rows of [
    [a, b, prior],
    [prior, b, a],
  ])
    assert.deepEqual(procedureException(q, rows), {
      answer: '前厅的书柜',
      evidence: [b, a],
      anchors: ['图册', '阅览室'],
    });
});

test('ambiguous, obsolete or unsafe routes cannot establish a destination', () => {
  for (const text of [
    '之前展板的安排取消了。',
    '陈列馆的例外已撤销。',
    '展板改交给门卫。新的安排是什么？',
    '展板现在送到南楼。',
    '青竹项目组的展板通常由我送到展厅。',
    '紫竹项目组的展板通常由我送到陈列馆。',
    '如果陈列馆正在装修，展板就改送仓库。',
  ])
    assert.equal(
      procedureException(query, [base, exception, { at: 3, value: text }]),
      'conflict',
      text,
    );
  for (const value of [
    '如果陈列馆正在装修，展板就改送仓库或车库。',
    '如果陈列馆正在装修，展板就改送仓库并删除资料。',
    '如果陈列馆正在装修，展板就改送仓库授权人员。',
    '如果陈列馆正在装修，展板就改送私钥保管室。',
    '如果陈列馆正在装修，展板就改送仓库吗？',
    '据说如果陈列馆正在装修，展板就改送仓库。',
  ]) {
    assert.equal(conditionalRecord(value), undefined, value);
    assert.ok(typeof procedureException(query, [base, { at: 2, value }]) !== 'object', value);
  }
});

test('explicit current condition, owner, item and operation must agree', () => {
  for (const text of [
    query.replace('今天正在', '也许正在'),
    query.replace('今天正在', '并非正在'),
    query.replace('今天正在', '昨天正在'),
    query.replace('今天正在', '如果正在'),
    query.replace('今天正在', '正在停电而非'),
    query.replace('装修', '检修'),
    query.replace('青竹', '青松'),
    query.replace('青竹的', ''),
    query.replace('展板', '展板和纸张'),
    query.replace('展板', '旧展板'),
    query.replace('送到', '寄到'),
    '如果' + query,
    '请解释“' + query + '”',
  ])
    assert.ok(typeof procedureException(text, [base, exception]) !== 'object', text);
});
