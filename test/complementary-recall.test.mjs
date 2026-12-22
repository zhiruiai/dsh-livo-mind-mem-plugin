import test from 'node:test';
import assert from 'node:assert/strict';
import { selectOnlineEvidence } from '../lib/retrieval/online-selector.js';

const messages = [
  '我的风筝连续试飞了四十五分钟。',
  '今天早上风筝结束试飞时是09:25。',
  '同一场地的航模下午一点落地。',
];
function setup({
  input = messages,
  first = { intent: 'fact', ids: [2] },
  next = 1,
  query = '风筝几点开始试飞的？',
  invalidate = false,
} = {}) {
  const calls = [];
  let live = true;
  const candidates = input.map((value, i) => ({
    key: 'private-key-' + i,
    kind: 'observation',
    value,
    mode: 'explicit',
    evidence: [{ id: 'source-' + i, text: value }],
  }));
  const llm = {
    async *stream(req) {
      calls.push(req);
      const answer = calls.length === 1 ? first : next;
      if (calls.length === 2 && invalidate) live = false;
      if (answer === 'fail') throw new Error('unavailable');
      yield { type: 'block-end', index: 0, block: { type: 'text', text: JSON.stringify(answer) } };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };
  return {
    calls,
    run: (opts = {}) =>
      selectOnlineEvidence({
        llm,
        text: query,
        provider: 'local',
        model: 'test',
        maxSelected: 2,
        isCurrent: () => live,
        candidates,
        ...opts,
      }),
  };
}

test('an incomplete temporal selection can ask for one complementary record from the same authorized view', async () => {
  const { calls, run } = setup();
  assert.deepEqual((await run()).sourceIds, ['source-1', 'source-0']);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].signal, calls[1].signal);
  assert.equal(calls[1].maxTokens, 8);
  assert.deepEqual(calls[1].messages, calls[0].messages);
  assert.match(calls[1].system, /编号.{0,3}2/u);
  assert.doesNotMatch(JSON.stringify(calls[1]), /private-key|source-/u);
});

test('a second look cannot expand a refusal, identity boundary, evidence limit or an already complete selection', async () => {
  for (const [scenario, extra] of [
    [{ first: { intent: 'skip', ids: [] } }],
    [{ first: { intent: 'clarify', ids: [2] } }],
    [{ first: { intent: 'fact', ids: [2, 1] } }],
    [{}, { maxSelected: 1 }],
    [{}, { allowFact: false }],
    [{ query: '风筝几点结束试飞？' }],
    [{ query: '我昨天几点下班？' }],
    [{ query: '风筝的颜色是什么？' }],
  ]) {
    const { run, calls } = setup(scenario);
    await run(extra);
    assert.equal(calls.length, 1, JSON.stringify([scenario, extra]));
  }
});

test('only a distinct valid nomination can extend a selection and a revision voids both', async () => {
  for (const next of [0, 2, 3, 9, null, [1], { intent: 'fact', ids: [1] }, 'fail']) {
    const { run, calls } = setup({ next });
    assert.deepEqual((await run()).sourceIds, ['source-1']);
    assert.equal(calls.length, 2);
  }
  assert.equal(await setup({ invalidate: true }).run(), null);
});

test('a single changed amount still needs the initial amount and no other item', async () => {
  const { calls, run } = setup({
    query: '水桶里还剩多少升清水？',
    input: ['这个水桶先装了九升清水。', '水桶里的清水我用去三升。', '储水箱里还剩八升。'],
  });
  assert.deepEqual((await run()).sourceIds, ['source-1', 'source-0']);
  assert.equal(calls.length, 2);
});

test('an amount in the same unit cannot be borrowed from an unrelated object', async () => {
  const { run } = setup({
    query: '水桶里还剩多少升清水？',
    input: ['这个水桶先装了九升清水。', '水桶里的清水我用去三升。', '储水箱里还剩八升。'],
    next: 3,
  });
  assert.deepEqual((await run()).sourceIds, ['source-1']);
});

test('a single endpoint can ask for the other end of the same activity', async () => {
  const { run, calls } = setup({
    query: '昨天清点货物一共用了多少分钟？',
    input: [
      '我昨天09:05开始清点货物。',
      '我昨天10:10清点完最后一批。',
      '我记得昨天10:15开始了例会。',
    ],
  });
  assert.deepEqual((await run()).sourceIds, ['source-1', 'source-0']);
  assert.equal(calls.length, 2);
  assert.doesNotMatch(calls[1].system, /3/u);
});

test('a total change is not the starting quantity, and a matching weekday alone is not a subject', async () => {
  const s = setup({
    query: '周二我带去的布料还剩多少米？',
    input: [
      '周二我给剧团带了三卷布料，每卷六米。',
      '周二我一共用掉八米布料。',
      '周三我给剧团带了二十米布料。',
      '周二我给其他人带了一米松紧带。',
    ],
  });
  assert.deepEqual((await s.run()).sourceIds, ['source-1', 'source-0']);
  assert.equal(s.calls.length, 2);
  assert.doesNotMatch(s.calls[1].system, /[34]/u);
});
test('a refund is only a change to the price', async () => {
  const s = setup({
    query: '退了差价之后，印刷厂海报实际花了多少元？',
    input: [
      '印刷厂的海报订了两套，每套十九元。',
      '海报那一单后来退了我七元差价。',
      '画框退了我二十元。',
    ],
  });
  assert.deepEqual((await s.run()).sourceIds, ['source-1', 'source-0']);
  assert.equal(s.calls.length, 2);
});
