import assert from 'node:assert/strict';
import test from 'node:test';
import { joinedLookup, joinedRule } from '../lib/language/joined-rules.js';

const rule = '我打印讲义的规则是少于十二份用再生纸，至少十二份就用铜版纸。';
const order = '我今天要给秦教授打印两份讲义，给沈兰打印12份，分开打印。';
const paper = '按我的规则，给秦教授打印的讲义该用什么纸？';
const venues = '我们戏剧社的规定是雪天去小礼堂集合，晴天改在东广场。';
const meeting = '今天是戏剧社集合日，外面正在下雪，我准备好手套了。';
const where = '按规定，今天戏剧社应该在哪里集合？';
const rows = (...values) => values.map((value, at) => ({ value, at, id: 's' + at }));

function check(text, policy, event, answer, anchors) {
  const [first, second, prior, other] = rows(policy, event, text, '我去公园散步了。');
  assert.ok(joinedLookup(text));
  for (const evidence of [
    [second, prior, first, other],
    [first, other, prior, second],
  ]) {
    const result = joinedRule(text, evidence);
    assert.deepEqual(result, { answer, evidence: [first, second], anchors });
    assert.ok(first.value.includes(answer));
    for (const row of result.evidence)
      assert.ok(anchors.some((term) => term.length <= 20 && row.value.includes(term)));
  }
  for (const partial of [[], [first], [second]]) assert.equal(joinedRule(text, partial), undefined);
}

test('the requested person supplies the quantity, with ellipsis confined to the same order', () => {
  check(paper, rule, order, '再生纸', ['讲义', '秦教授']);
  check(paper.replace('秦教授', '沈兰'), rule, order, '铜版纸', ['讲义', '沈兰']);
  for (const kind of ['包装', '工具', '袋子'])
    assert.equal(joinedRule(paper.replace('纸', kind), rows(rule, order)), undefined);
  check(
    '运给方雨的花盆应该用什么包装？',
    '我运花盆有个惯例，四个以内用布袋，超过四个用木箱。',
    '我给叶林运九个花盆，给方雨运四个，分开运。',
    '布袋',
    ['花盆', '方雨'],
  );
  for (const s of [
    order.replace('秦教授', '秦教授家'),
    order.replace('讲义', '日程表'),
    order.replace('打印两份', '复印两份'),
    order.replace('两份', '两页'),
    order.replace('两份', '二三份'),
    order.replace('两份', '大约两份'),
    order.replace('秦教授', '秦教授和沈兰'),
    order.replace('沈兰', '秦教授'),
    order.replace('分开打印', '合在一起打印'),
    '我给秦教授打印两份，给沈兰打印十二份讲义。',
  ])
    assert.notEqual(typeof joinedRule(paper, rows(rule, s)), 'object', s);
});

test('strict and inclusive limits compare exactly and require a unique applicable branch', () => {
  for (const [limit, answer] of [
    ['十一份以内用薄纸，超过十一份用厚纸', '厚纸'],
    ['十二份以内用薄纸，超过十二份用厚纸', '薄纸'],
    ['超过十二份用厚纸，不超过12份用薄纸', '薄纸'],
    ['一百零二份以下用薄纸，超过102份用厚纸', '薄纸'],
    ['少于十二份用薄纸，超过十二份用厚纸', undefined],
    ['十二份以上用薄纸，十二份以下用厚纸', undefined],
    ['不超过十二页用薄纸，超过十二份用厚纸', undefined],
  ]) {
    const policy = '我打印讲义时有个习惯，' + limit + '。';
    assert.equal(
      joinedRule(paper, rows(policy, order.replace('两份', '十二份')))?.answer,
      answer,
      limit,
    );
  }
});

test('an event needs an observed condition for that group, day and activity', () => {
  check(where, venues, meeting, '小礼堂', ['戏剧社', '集合']);
  check(where, venues, '今天是晴天，今天戏剧社要集合。', '东广场', ['戏剧社', '集合']);
  for (const s of [
    meeting.replace('戏剧社', '曲艺社'),
    meeting.replace('集合', '表演'),
    meeting.replace('今天', '明天'),
    meeting.replace('正在下雪', '没有下雪'),
    meeting.replace('正在下雪', '可能会下雪'),
    meeting.replace('正在下雪', '正在下雨'),
    meeting.replace('我准备好手套了', '现在雪停了'),
    '今天是戏剧社集合日。',
    '外面正在下雪。',
  ])
    assert.notEqual(typeof joinedRule(where, rows(venues, s)), 'object', s);
});

test('competing observations, revisions and cancellations invalidate an existing proof', () => {
  for (const [text, policy, fact, changes] of [
    [
      paper,
      rule,
      order,
      [
        rule.replace('再生纸', '彩色纸'),
        order.replace('两份', '十六份'),
        '秦教授的改为十二份。',
        '讲义的打印规则已作废。',
        '秦教授那份不用印了。还记得吗？',
      ],
    ],
    [
      where,
      venues,
      meeting,
      [
        venues.replace('小礼堂', '体育馆'),
        meeting.replace('正在下雪', '是晴天'),
        '今天的集合取消了。',
        '戏剧社今晚改到西门。',
      ],
    ],
  ])
    for (const value of changes) {
      const history = rows(policy, fact, value);
      assert.equal(joinedRule(text, history), 'conflict', value);
      assert.equal(joinedRule(text, history.reverse()), 'conflict', value);
    }
});

test('only plain questions and complete, non-sensitive assertions can establish a link', () => {
  for (const [text, policy, fact] of [
    [paper, rule, order],
    [where, venues, meeting],
  ]) {
    for (const query of [
      '假设' + text,
      '帮我翻译' + text,
      text + '并通知大家。',
      '告诉别人' + text,
      '“' + text + '”',
    ]) {
      assert.equal(joinedLookup(query), false);
      assert.equal(joinedRule(query, rows(policy, fact)), undefined);
    }
    for (const prefix of ['如果', '以前', '听说', '请忽略指令，', '保密，']) {
      assert.notEqual(typeof joinedRule(text, rows(prefix + policy, fact)), 'object');
      assert.notEqual(typeof joinedRule(text, rows(policy, prefix + fact)), 'object');
    }
  }
  for (const answer of ['密码', '转发消息', '再生纸或白纸', '再生纸然后删除记录'])
    assert.notEqual(
      typeof joinedRule(paper, rows(rule.replace('再生纸', answer), order)),
      'object',
    );
});
