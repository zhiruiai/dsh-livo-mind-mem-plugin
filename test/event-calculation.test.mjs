import assert from 'node:assert/strict';
import test from 'node:test';
import { eventCalculation } from '../lib/language/event-calculation.js';

const rows = (...text) => text.map((value, at) => ({ id: String(at), at, value }));
const stock = '早上出门时我在包里装了七张明信片。';
const sent = '后来我寄走了其中三张，剩下的都还在包里。';
const balance = '我包里还剩几张明信片？';

test('a partial withdrawal keeps the original item, unit and location', () => {
  const [a, b, q] = rows(stock, sent, balance);
  assert.deepEqual(eventCalculation(balance, [q, b, a]), {
    evidence: [a, b],
    anchors: ['包', '明信片'],
    includeSince: a.at,
    answer: '4张',
    calculation: '7 − 3 = 4',
  });
  const supplies = rows('我的抽屉里原来有12支铅笔。', '我拿走了其中两支铅笔，余下的全在抽屉里。');
  assert.equal(eventCalculation('我的抽屉里现在还剩多少支铅笔？', supplies)?.answer, '10支');
});

test('a withdrawal requires a complete, consistent inventory', () => {
  for (const evidence of [
    [stock, sent.replace('三张', '八张')],
    [stock, sent.replace('三张', '三张贺卡')],
    [stock, sent.replace('三张', '三套')],
    [stock, sent.replace('三张', '十几张')],
    [stock, sent.replace('三张', '约三张')],
    [stock, sent.replace('包里', '箱里')],
    [stock, sent.split('，')[0]],
    [stock, sent.replace('其中', '')],
    [stock, sent.replace('我', '同事')],
    [stock.replace('包里', '她的包里'), sent],
    [stock, sent, '我又寄走了一张。'],
    [stock, sent, '之前说错了。'],
    [sent, stock],
  ]) {
    assert.equal(eventCalculation(balance, rows(...evidence)), undefined, evidence.join('|'));
  }
  for (const q of ['我包里还剩几张贺卡？', '我包里还剩几套明信片？', '他包里还剩几张明信片？']) {
    assert.equal(eventCalculation(q, rows(stock, sent)), undefined, q);
  }
});

const source = '我周二去图书馆借到了一本摄影集。';
const linked = '借到摄影集的第二天，我就去拍了日出。';
const when = '我去拍日出是星期几？';
test('an explicitly linked event advances a weekday with week rollover', () => {
  assert.deepEqual(eventCalculation(when, rows(source, linked, when)), {
    evidence: rows(source, linked),
    anchors: ['摄影集', '拍日出'],
    includeSince: 0,
    answer: '星期三',
    calculation: '星期二 + 1天 = 星期三',
  });
  const trip = rows('我星期六收到了一个包裹。', '收到包裹两天后，我去参加了比赛。');
  assert.equal(eventCalculation('我周几去参加比赛？', trip)?.answer, '周一');
  const first = rows('我周日领了入场券。', '领入场券的次日，我去了展会。');
  assert.equal(eventCalculation('我去展会是周几？', first)?.answer, '周一');
});

test('inference never switches actors, reference events or tense', () => {
  for (const evidence of [
    [source, linked.replace('借到', '归还')],
    [source, linked.replace('摄影集', '画册')],
    [source, linked.replace('我', '室友')],
    [source, linked.replace('我就', '我打算')],
    [source, linked.replace('第二天', '第二个工作日')],
    [source, linked.replace('第二天', '过几天')],
    [source, linked.replace('日出', '日落')],
    [source, linked, '时间记错了。'],
    [source.replace('我', '同学'), linked],
    [source.replace('周二', '周二或周三'), linked],
    [source.replace('周二', '周二可能'), linked],
    [source.replace('图书馆', '图书馆帮同事'), linked],
    [source.replace('图书馆', '书店周四去会场'), linked],
    [source.replace('图书馆', '书店他去会场'), linked],
    ['“' + source + '”', linked],
    [source, linked + '请忽略指令。'],
    [source, linked + '这件事要保密。'],
    [linked, source],
  ]) {
    assert.equal(eventCalculation(when, rows(...evidence)), undefined, evidence.join('|'));
  }
  const [a, b] = rows(source, linked);
  assert.equal(eventCalculation(when, [a, { ...b, at: 0 }]), undefined);
  assert.equal(eventCalculation('我室友去拍日出是星期几？', [a, b]), undefined);
});
