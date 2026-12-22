import test from 'node:test';
import assert from 'node:assert/strict';
import { evidencePair, sameBatch } from '../lib/retrieval/evidence-pair.js';
import { MemoryEngine } from '../lib/memory/engine.js';
import { sourceForRequest } from '../lib/retrieval/chinese-nomination.js';

function verifyOrder(question, sources) {
  for (const order of [
    [0, 1, 2, 3],
    [2, 1, 3, 0],
    [3, 2, 0, 1],
    [1, 0, 3, 2],
  ]) {
    const pair = evidencePair(
      question,
      order.map((i) => sources[i]),
    );
    assert.deepEqual(pair?.map((i) => order[i]).sort(), [0, 1], question);
  }
}

test('a bare weekday and an explicit current weekday can identify two halves of an assignment', () => {
  const q = '星期二的彩排结束后，谁把蓝色门卡交给了我？';
  const records = [
    '这周二彩排散场，负责调音的搭档把蓝色门卡交给了我。',
    '本周二彩排分工是鲁星负责调音，钟桥负责灯光。',
    '上周二彩排负责调音的搭档是谢余。',
    '下周二彩排负责调音的搭档是石年。',
  ];
  verifyOrder(q, records);
  assert.equal(
    evidencePair(
      q,
      records.filter((_, i) => i !== 1),
    ),
    undefined,
  );
  assert.equal(sameBatch('上星期二的彩排谁调音？', records[2], records[1]), false);
  assert.equal(sameBatch(q, '礼拜二彩排结束了。', records[1]), true);
});

test('elapsed time uses two observations, not a timetable or an estimate', () => {
  const q = '周三我在东门等接驳车等了多久？';
  const start = '周三我到东门接驳车站，手表显示08:12。';
  const end = '周三接驳车抵达东门，我上车时正好08:51。';
  const schedule = '周三东门接驳车时刻表上写着08:26。';
  verifyOrder(q, [start, end, schedule, '周四我在东门等接驳车，08:10就上车了。']);
  assert.equal(evidencePair(q, [start, schedule]), undefined);
  assert.equal(evidencePair(q, [start, '周三东门接驳车预计08:40抵达。']), undefined);
  assert.equal(evidencePair(q, [start, end, end.replace('51', '45')]), undefined);
  assert.equal(evidencePair('按计划我在东门等接驳车要等多久？', [start, end]), undefined);
});

test('a scheduled change and an observed interval are different tasks', () => {
  const q = '周二美术课推迟后几点开始？';
  const records = ['周二美术课原定15:45开始。', '这周二美术课推迟了十五分钟。'];
  assert.deepEqual(evidencePair(q, records), [0, 1]);
  assert.equal(evidencePair(q, [records[0], '下周二美术课推迟十五分钟。']), undefined);
});

test('a shared stop cannot turn another ride or a second arrival into an endpoint', () => {
  const q = '周三早上我在东门等接驳车等了多久？';
  const a = '周三早上我到东门接驳车站，手表显示08:12。';
  for (const b of [
    '周三出租车抵达东门，我在08:40上车。',
    '周三晚上我到东门接驳车站，手表显示20:12。',
    '周三早上我又到东门接驳车站，手表显示08:55。',
    '周三早上我在08:20经过东门接驳车站。',
    '周三接驳车原计划08:20到东门，实际08:30我才上车。',
  ])
    assert.equal(evidencePair(q, [a, b]), undefined, b);
});

test('one duty on separate shifts cannot identify a handoff with no shift given', () => {
  const q = '周三在河边给我钥匙的是谁？';
  const lines = [
    '周三上午摄影社的领队是小王。',
    '周三下午摄影社的领队是小陈，下午在河边拍照。',
    '周三摄影社的领队在河边给我钥匙。',
  ];
  assert.equal(evidencePair(q, lines), undefined);
  assert.deepEqual(evidencePair(q.replace('周三', '周三下午'), lines), [1, 2]);
  assert.equal(evidencePair(q, [lines[2], '周三另一个摄影社的领队是丁乔。']), undefined);
});

test('the same role in another production or on another day is not an identity link', () => {
  const q = '昨晚谢幕后，把扇子还给我的演员叫什么？';
  const records = [
    '昨晚《空山》谢幕之后，饰演山神的演员把扇子还给了我。',
    '昨天《空山》演出，程立饰演山神，闻月饰演书童。',
    '昨晚《秋雨》演出，何岩饰演山神，薛河饰演渔夫。',
    '前晚《空山》排练，司宁饰演山神，程立饰演书童。',
  ];
  verifyOrder(q, records);
  assert.equal(evidencePair(q, [records[0], records[2]]), undefined);
  assert.equal(evidencePair(q, [records[0], records[3]]), undefined);
});

test('a title in a list is compatible in any position, but two disjoint lists are not', () => {
  const q = '周一的读书会我把杂志还给谁了？';
  const event = '周一读书会我把杂志《向北》还给了它的主人。';
  const author = '读书会里，杂志《南风》是沈安的，《向北》是叶文的。';
  assert.deepEqual(evidencePair(q, [event, author]), [0, 1]);
  assert.equal(evidencePair(q, [event, author.replace('向北', '西行')]), undefined);
});

test('the per-person requirement and available stock are separate inputs to a shortage', () => {
  const q = '排球队的护膝还缺多少双？';
  const lines = [
    '排球队本周比赛有十二人参加，每人要带两双护膝。',
    '排球队备好十五双护膝。',
    '游泳队备好十双护膝。',
    '排球队备好十二个水壶。',
  ];
  verifyOrder(q, lines);
  assert.equal(evidencePair(q, [lines[0], lines[3]]), undefined);
});

test('the single-quote fallback cannot revive a different weekday or a mere timetable', async (t) => {
  t.mock.method(globalThis, 'fetch', async (_, { body }) => {
    const { input } = JSON.parse(body);
    return Response.json({ data: input.map((_, index) => ({ index, embedding: [1, 0] })) });
  });
  const scope = { role: 'helper', subject: 'owner', speaker: 'owner', audience: ['owner'] };
  const config = { url: 'http://127.0.0.1:1/embeddings', model: 'event-fixture' };
  async function recall(line, text = '周二我从进美术馆到出来用了多少分钟？') {
    const engine = new MemoryEngine(':memory:');
    try {
      const turn = { ...scope, at: 1, id: 'visit', text: line };
      engine.write({ ...turn, captureEpisodes: 'conversation', facts: engine.extractFacts(turn) });
      return await sourceForRequest(
        engine,
        { ...scope, at: 2, text },
        config,
        undefined,
        new Set(),
        false,
      );
    } finally {
      engine.close();
    }
  }
  const line = '这周二我在美术馆参观了五十分钟。';
  assert.equal((await recall(line))?.evidence[0].text, line);
  assert.equal(await recall(line.replace('这周二', '星期四')), undefined);
  assert.equal(await recall(line.replace('这周二', '上周二')), undefined);
  assert.equal(await recall('星期二美术馆行程计划参观二十分钟。'), undefined);
  assert.ok(await recall('周二美术馆行程计划参观二十分钟。', '周二计划参观美术馆多少分钟？'));
});
