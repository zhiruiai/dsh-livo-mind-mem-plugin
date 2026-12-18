import test from 'node:test';
import assert from 'node:assert/strict';
import { groundedAnswerCandidate, recoverGroundedAnswer } from '../lib/answer/grounded-answer.js';

const question = '我的集合时间是什么？';
function contexts(quote, value) {
  const evidence = [{ id: 'turn', at: 1, quote }];
  return [
    { memory: quote },
    { tentative: true, selectedSources: true, evidence },
    { items: [{ action: 'explicit', key: '集合时间', value, evidence }] },
  ];
}

test('an adjacent time change answers current and historical questions separately', () => {
  for (const change of ['改到了', '调整到', '换到']) {
    for (const data of contexts('我的集合时间是周五，后来' + change + '周六。', '周六')) {
      assert.equal(recoverGroundedAnswer('周五。', question, data), '周六。');
      assert.equal(recoverGroundedAnswer('不知道', '我的集合时间原来是什么？', data), '周五。');
    }
  }
});

test('withdrawals and unresolved corrections cannot certify a stale value', () => {
  for (const end of [
    '后来取消了',
    '之前说错了',
    '这条作废',
    '后来改期了',
    '不再有效',
    '重新定了时间',
  ]) {
    for (const data of contexts('我的集合时间是周五，' + end + '。', '周五')) {
      assert.equal(groundedAnswerCandidate(question, data), null, end);
    }
  }
});

test('a possible change or an incompatible replacement cannot confirm a time', () => {
  for (const end of [
    '可能改到周六',
    '打算换到周日',
    '后来改到北门',
    '后来改到周六还是周日',
    '后来改到周六了？',
    '可能改成周六',
    '打算改为周日',
    '没有改成周六',
    '后来改成了周六还是周日',
  ]) {
    for (const data of contexts('我的集合时间是周五，' + end, '周五')) {
      assert.equal(groundedAnswerCandidate(question, data), null, end);
    }
  }
});
