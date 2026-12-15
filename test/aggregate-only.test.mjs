import assert from 'node:assert/strict';
import test from 'node:test';
import { aggregateOnly } from '../lib/language/aggregate-only.js';

const total = '寄往青岛和烟台的两笔邮费合计四十元。';
const ask = '寄往烟台的邮费是多少？';
const rows = (...values) => values.map((value) => ({ value }));

test('a pair total cannot be assigned to an individual or divided without evidence', () => {
  assert.equal(aggregateOnly(ask, rows(total)), true);
  assert.equal(aggregateOnly('寄往青岛的邮费是多少？', rows(total)), true);
  for (const question of [
    '寄往青岛和烟台的邮费是多少？',
    '寄往烟台的邮费平均是多少？',
    '寄往无锡的邮费是多少？',
    '寄往烟台的车费是多少？',
    '如果平分，寄往烟台的邮费是多少？',
  ])
    assert.equal(aggregateOnly(question, rows(total)), false, question);
});

test('extra operands, equal splits and retractions veto the missing-value guard', () => {
  for (const extra of [
    '寄往青岛的邮费是十元。',
    '烟台那次包邮。',
    '两笔邮费一样。',
    '两笔各付20元。',
    '这两件的价格相同。',
    '另一件是15块。',
    '两笔对半分。',
    '其中一笔一折。',
    '邮费记录作废。',
  ])
    assert.equal(aggregateOnly(ask, rows(total, extra)), false, extra);
});
