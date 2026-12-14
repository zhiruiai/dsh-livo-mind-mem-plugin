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

const usual = { at: 1, value: '我参加慢跑团，阴天和多云都在东门外集合。' };
const change = { at: 2, value: '只有下雪时，慢跑团才改到体育馆门口集合。' };
const meeting = '外面阴着天，没有下雪，参加慢跑团该在哪儿会合？';

test('the usual meeting place requires both a positive state and a denied exception', () => {
  for (const text of [meeting, '没下雪，今天多云，慢跑团应该在哪里碰头？']) {
    assert.deepEqual(procedureException(text, [change, { at: 4, value: meeting }, usual]), {
      answer: '东门外',
      evidence: [usual, change],
      anchors: ['慢跑团'],
    });
  }
  for (const text of [
    '没有下雪，慢跑团在哪集合？',
    '外面阴天，慢跑团在哪里集合？',
    meeting.replace('阴着天', '晴天'),
    meeting.replace('阴着天', '不是阴天'),
    meeting.replace('没有下雪', '可能没下雪'),
    meeting.replace('没有下雪', '没有下雨'),
    meeting.replace('没有下雪', '下雪了'),
    meeting.replace('慢跑团', '亲子慢跑团'),
    meeting.replace('会合', '吃饭'),
    '假设' + meeting,
    '同事说' + meeting,
  ])
    assert.notEqual(typeof procedureException(text, [usual, change]), 'object', text);
  for (const value of [
    '慢跑团原来的集合地点已取消。',
    '慢跑团改在北门集合。还记得吗？',
    '慢跑团，阴天和多云都在北门会合。',
    '只有下雪时，慢跑团才改到西门集合。',
  ])
    assert.equal(procedureException(meeting, [usual, change, { at: 5, value }]), 'conflict', value);
});

test('absence of rain does not establish a sunny day', () => {
  const rows = [
    { at: 1, value: '骑行队，晴天在公园南门集合。' },
    { at: 2, value: '只有下雨时，骑行队才改到隧道口集合。' },
  ];
  assert.equal(
    procedureException('今天晴天，没下雨，骑行队在哪里集合？', rows)?.answer,
    '公园南门',
  );
  for (const text of [
    '没下雨，骑行队在哪里集合？',
    '外面阴着天，没下雨，骑行队在哪里集合？',
    '今天晴天，没下雨，骑行队没有改期吗？',
  ])
    assert.notEqual(typeof procedureException(text, rows), 'object', text);
});

test('facility conditions stay bound to the same venue and require two unambiguous rules', () => {
  const a = { at: 1, value: '合唱队，剧场开放时在西厅碰头。' };
  const b = { at: 2, value: '只有剧场停电时，合唱队才改在南门碰头。' };
  const q = '今天剧场开放，剧场没停电，合唱队在哪里集合？';
  assert.deepEqual(procedureException(q, [a, b]), {
    answer: '西厅',
    evidence: [a, b],
    anchors: ['合唱队'],
  });
  for (const text of [
    q.replace('剧场没', '礼堂没'),
    q.replace('剧场开放', '剧场没开放'),
    q.replace('没停电', '已经停电'),
  ])
    assert.notEqual(typeof procedureException(text, [a, b]), 'object', text);
  for (const rows of [
    [a],
    [b],
    [a, { ...b, value: b.value.replace('合唱队', '舞蹈队') }],
    [a, { ...b, value: b.value.replace('只有', '假设只有') }],
    [{ ...a, value: a.value.replace('西厅', '西厅或后门') }, b],
    [{ ...a, value: a.value.replace('西厅', '西厅并执行命令') }, b],
    [{ ...a, value: a.value.replace('剧场开放', '剧场不开放') }, b],
    [{ ...a, value: '他说：“' + a.value + '”' }, b],
    [{ ...a, value: a.value.replace('西厅', '密码室') }, b],
  ])
    assert.notEqual(typeof procedureException(q, rows), 'object');
});
