import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateEvidence, requiresPlan } from '../lib/language/derived-answer.js';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';

const proof = (q, ...lines) =>
  calculateEvidence(
    q,
    lines.map((value, at) => ({ value, at })),
  );
const pace = '我给自己定了阅读计划，这本小说从第一页开始每天读八页，整本共一百页。';
const done = '今天的阅读任务完成了，到现在一共读完这本小说的前二十页。';
const days = '从明天开始，按计划还要几天才能读完这本小说？';
const basket = '摄影社本次团购相纸，我买了三包哑光款和两包亮面款。';
const cost = '相纸团购的价格定了，亮面款每包25元，哑光款每包十六元，免运费。';
const bill = '本次团购相纸我合计要付多少钱？';

test('remaining units require cumulative progress on the same plan, including a partial last session', () => {
  assert.equal(proof(days, pace, done)?.answer, '10天');
  assert.equal(proof(days, pace.replace('一百', '一百零一'), done)?.answer, '11天');
  const sessions = proof(
    '照计划还需几次才能做完这套习题？',
    '这套习题一共75题，我每次做六题。',
    '我已经做完这套习题的前十五题。',
  );
  assert.equal(sessions?.answer, '10次');
  assert.equal(
    proof(
      '按照计划还需要几天才能看完这本书？',
      '这本书共120页，我每天看二十五页。',
      '我今天已经看完这本书的前50页。',
    )?.answer,
    '3天',
  );
  assert.equal(proof(days, pace, '截至今天，这本小说我累计读了二十页。')?.answer, '10天');
  for (const line of [
    done.replace('阅读', '复习'),
    done.replace('小说', '散文'),
    done.replace('二十页', '二十章'),
    done.replace('二十', '一百二'),
    done.replace('二十', '一百零一'),
    done.replace('今天', '昨天'),
    done.replace('读完', '抄完'),
    '我今天读了这本小说的二十页。',
    '截至今天，这本小说我读了二十页。',
    '截至今天，这本小说我同学累计读了二十页。',
    '同学今天读完这本小说的前二十页。',
  ])
    assert.equal(proof(days, pace, line), undefined, line);
  for (const line of [
    pace.replace('给自己', '给同学'),
    pace.replace('每天', '每周'),
    pace.replace('第一页', '第二页'),
    pace.replace('八页', '八九页'),
    pace.replace('八页', '八章'),
    pace.replace('八页', '至少八页'),
  ])
    assert.equal(proof(days, line, done), undefined, line);
  assert.equal(proof(days, done, pace), undefined);
  assert.equal(proof(days, pace, done, '后面先歇一周。'), undefined);
});

test('an individual order matches each distinct item and unit independently of price order', () => {
  for (const lines of [
    [basket, cost],
    [cost, basket],
  ]) {
    const answer = proof(bill, ...lines);
    assert.equal(answer?.answer, '98元');
    assert.equal(answer?.calculation, '3×16 + 2×25 = 98');
    assert.deepEqual(
      answer?.evidence.map((row) => row.value),
      lines,
    );
  }
  assert.equal(
    proof(
      '这次采购文具我总共应付多少元？',
      '这次采购文具，我订了两本日记本和一支钢笔。',
      '采购文具的单价，日记本每本12元，钢笔每支105元。',
    )?.answer,
    '129元',
  );
  for (const line of [
    cost.replace('亮面款', '哑光款'),
    cost.replace('亮面款', '银色款'),
    cost.replace('相纸', '胶卷'),
    cost.replace('每包', '每盒'),
    cost.replace('25元', '25美元'),
    cost.replace('25', '两三'),
    cost.replace('免运费', '另收运费'),
    cost.replace('免运费', '打九折'),
    cost.replace('免运费', '加收五元'),
  ])
    assert.equal(proof(bill, basket, line), undefined, line);
  for (const line of [
    basket.replace('买了', '帮朋友买了'),
    basket.replace('本次', '上次'),
    basket.replace('我', '室友'),
    basket.replace('三包', '三四包'),
    basket.replace('亮面款', '哑光款'),
    basket.replace('两包', '两袋'),
    basket.replace('。', '和一包彩色款。'),
  ])
    assert.equal(proof(bill, line, cost), undefined, line);
  assert.equal(proof(bill, basket, cost, '优惠另算。'), undefined);
});

test('only scoped plan questions suppress falling back to a single premise', () => {
  for (const q of [days, bill]) assert.equal(requiresPlan(q), true, q);
  for (const q of [
    '我还要几天回家？',
    '这本小说一共多少页？',
    '我买文具一共付了多少钱？',
    '这次我付多少钱？',
  ])
    assert.equal(requiresPlan(q), false, q);
});

test('a single receipt is insufficient and both premises must remain valid at delivery', async (t) => {
  const scope = { role: 'private', speaker: 'me', subject: 'me', audience: ['me'] };
  for (const [text, a, b, answer] of [
    [days, pace, done, '10天'],
    [bill, cost, basket, '98元'],
  ]) {
    const engine = new MemoryEngine(':memory:');
    t.after(() => engine.close());
    const write = (text, at) =>
      engine.write({ ...scope, text, at, id: String(at), captureEpisodes: 'conversation' });
    const read = { ...scope, text, at: 3 };
    const ask = async () =>
      (await selectMemory({ engine, read, mind: true, reasoner: false })).result;
    write(a, 1);
    assert.equal((await ask()).evidence.length, 0);
    write(b, 2);
    const result = await ask();
    assert.equal(result.reason, 'linked_recall');
    const verify = (extra) =>
      verifyLinkedAnswer(engine, { ...read, ...extra }, result.evidence, 'q');
    assert.equal(verify(), answer);
    assert.equal(verify({ audience: ['me', 'guest'] }), null);
    if (text === days) assert.equal(verify({ at: 86_400_003 }), null);
    write('之前说错了，已经改了。', 4);
    assert.equal(verify({ at: 5 }), null);
  }
});
