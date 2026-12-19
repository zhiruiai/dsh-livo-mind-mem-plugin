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
const posters = '这批海报一共37张。';
const box = '每个纸箱最多能装八张海报。';
const boxes = '装完这批海报至少要几个纸箱？';
const sets = '这套练习共四组，每组有20题。';
const finished = '这套练习我累计做完了31题。';
const rest = '这套练习我还要做多少题？';
const truck = '这次搬家只有一辆货车，每趟最多能运6箱书。';
const stock = '装车前清点物品，大家装好的书一共有 20 箱，都要用那辆货车运完。';
const trips = '把这些书全运完，最少得运几趟？';

test('processing rounds bind the same task, object, measure and unique equipment', () => {
  assert.equal(proof(trips, truck, stock)?.answer, '4趟');
  assert.equal(
    proof('这批零件处理完至少需要几轮？', '每轮最多能处理八件零件。', '这批零件合计十七件。')
      ?.answer,
    '3轮',
  );
  assert.equal(
    proof(
      '把这些礼品包都发完至少得发几轮？',
      '一轮最多发五包礼品。',
      '大家包好的礼品一共12包，都要发完。',
    )?.answer,
    '3轮',
  );
  for (const line of [
    stock.replace('货车', '客车'),
    stock.replace('运完', '卖完'),
    stock.replace('箱', '本'),
    stock.replace('书', '衣服'),
    stock.replace('都要', '部分要'),
    stock.replace('大家', '朋友'),
  ])
    assert.equal(proof(trips, truck, line), undefined, line);
  assert.equal(proof(trips.replace('运几', '搬几'), truck, stock), undefined);
  assert.equal(proof(trips, truck.replace('一辆', '两辆'), stock), undefined);
  assert.equal(proof(trips, truck, stock, '车临时换了。'), undefined);
});

test('whole containers require a matching item, measure and explicit capacity', () => {
  assert.equal(proof(boxes, posters, box)?.answer, '5个纸箱');
  assert.equal(proof(boxes, box, '这批海报有32张。')?.answer, '4个纸箱');
  assert.equal(
    proof('这些学员最少要分成几组？', '这些学员总共有十一人。', '这些学员每组最多6人。')?.answer,
    '2组',
  );
  for (const line of [
    '每个纸箱最多能装8张。',
    box.replace('纸箱', '纸袋'),
    box.replace('海报', '相纸'),
    box.replace('八张', '八卷'),
    box.replace('八张', '七八张'),
    box.replace('最多', '至少'),
    box.replace('最多能装', '装了'),
  ])
    assert.equal(proof(boxes, posters, line), undefined, line);
  assert.equal(proof(boxes, posters, box, '有一个箱子坏了。'), undefined);
  assert.equal(
    proof('装完这批海报至少要几个小时？', posters, box.replace('纸箱', '小时')),
    undefined,
  );
  assert.equal(proof(boxes, posters, box.replace('能装', '有')), undefined);
});

test('deduct only confirmed cumulative work, never damage or an isolated increment', () => {
  assert.equal(proof(rest, sets, finished)?.answer, '49题');
  assert.equal(proof(rest, sets, finished.replace('31', '80'))?.answer, '0题');
  assert.equal(proof(rest, sets, '我已经做完这套练习的前31题。')?.answer, '49题');
  assert.equal(proof(rest, sets, '我已经做完另一套练习的前31题。'), undefined);
  assert.equal(
    proof(
      '这批订单我还需要完成多少件？',
      '这批订单总共五批，每批16件。',
      '这批订单我累计完成了十二件。',
    )?.answer,
    '68件',
  );
  for (const line of [
    finished.replace('我', '小丁'),
    finished.replace('练习', '试卷'),
    finished.replace('累计', '又'),
    finished.replace('做完', '抄完'),
    finished.replace('31题', '31页'),
    finished.replace('31', '81'),
  ])
    assert.equal(proof(rest, sets, line), undefined, line);
  assert.equal(proof(rest, sets.replace('每组', '每页'), finished), undefined);
  assert.equal(proof(rest, sets.replace('有', '最多有'), finished), undefined);
  assert.equal(proof(rest, finished, sets), undefined);
  assert.equal(proof(rest, sets, finished, '昨天说错了。'), undefined);
});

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
  for (const q of [days, bill, boxes, rest]) assert.equal(requiresPlan(q), true, q);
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
    [boxes, posters, box, '5个纸箱'],
    [rest, sets, finished, '49题'],
    [trips, truck, stock, '4趟'],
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

test('a minimum is sufficient and one fewer container is never sufficient', () => {
  for (const limit of [1, 2, 7, 20, 113, 9999]) {
    for (const n of [1, limit - 1, limit, limit + 1, 2 * limit, 9999]) {
      if (n < 1 || n > 9999) continue;
      const total = '这批画册共' + n + '本。';
      const rule = '每箱最多能放' + limit + '本画册。';
      for (const facts of [
        [rule, total],
        [total, rule],
      ]) {
        const value = proof('这批画册至少要几箱？', ...facts)?.answer;
        assert.match(value, /^\d+箱$/u);
        const boxes = Number.parseInt(value, 10);
        assert.ok((boxes - 1) * limit < n && n <= boxes * limit);
      }
    }
  }
});
