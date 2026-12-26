import test from 'node:test';
import assert from 'node:assert/strict';
import { sameEvent } from '../lib/retrieval/evidence-pair.js';

test('社区 is not a named club, but a named club still disambiguates two accounts', () => {
  assert.ok(sameEvent(['周末社区开展什么活动？', '我们社区办了读书会。']));
  assert.ok(!sameEvent(['社区的青山社办了诗会。', '我们社区的碧水社办了诗会。']));
});

test('fleet names survive reversed rosters and retain their full two-character prefix', () => {
  const entry = '迎风车队接了甲地的货，飞鸿车队接了乙地的货。';
  const exit = '飞鸿车队去了西门，迎风车队去了东门。';
  assert.ok(sameEvent(['哪个车队去了西门？', entry, exit]));
  assert.ok(sameEvent(['哪支车队送货？', entry, '迎风车队开到东门。']));
  assert.ok(!sameEvent(['迎风车队停在路口。', '乘风车队已经到达。']));
  assert.ok(!sameEvent([entry, exit.replace('迎风', '乘风')]));
});
