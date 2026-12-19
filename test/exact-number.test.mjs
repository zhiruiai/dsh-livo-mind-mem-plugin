import assert from 'node:assert/strict';
import test from 'node:test';
import { positiveInteger } from '../lib/language/exact-number.js';

test('exact positive counts reject shorthand, mixed digits, approximations and missing place values', () => {
  for (const [token, n] of [
    ['9', 9],
    ['两', 2],
    ['十', 10],
    ['十二', 12],
    ['二十一', 21],
    ['二百', 200],
    ['两百零八', 208],
    ['一百一十', 110],
    ['一千零一十', 1010],
    ['两千零五', 2005],
    ['三千六百零一', 3601],
    ['九千九百九十九', 9999],
  ])
    assert.equal(positiveInteger(token), n, token);
  for (const token of [
    '',
    '0',
    '09',
    '0.3',
    '10000',
    '十几',
    '一两',
    '百',
    '十十',
    '两十',
    '十两',
    '一百五',
    '一百十',
    '二千二',
    '三千六十',
    '五百零十',
    '二百零',
    '一百三二',
    '六十零五',
    '百零一',
    '三千一百二',
    '300元',
    '一百2十',
    '二十多',
    '-20',
    '2.5',
    '三百左右',
  ])
    assert.equal(positiveInteger(token), 0, token);
});
