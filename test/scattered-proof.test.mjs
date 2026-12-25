import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';
import { calculateEvidence, requiresPlan } from '../lib/language/derived-answer.js';

const owner = { role: 'assistant', subject: 'owner', speaker: 'owner', audience: ['owner'] };
const noise = Array.from({ length: 160 }, (_, i) => '馆藏编号' + (i + 1) + '的图书已经登记。');
const working = [
  '青岭书屋于2024年2月27日开业。',
  '青岭书屋每周五休息。',
  '青岭书屋开业当天不计入营业日。',
];
const groups = [
  '本次研讨会的助教分成了三组。',
  '本次研讨会的助教每组有六人。',
  '本次研讨会的助教占总人数的30%。',
];
const dateQ = '青岭书屋的第3个营业日是几月几号？';
const countQ = '本次研讨会一共有多少人？';
const calc = (q, lines) =>
  calculateEvidence(
    q,
    lines.map((value, at) => ({ value, at })),
  )?.answer;

test('complete two-hop proofs span the retained window, even when a later withdrawal has no name', async (t) => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  let at = 0;
  const add = (text) =>
    engine.write({ ...owner, text, at: ++at, id: 's' + at, captureEpisodes: 'conversation' });
  const start = '我周末去学篆刻的地方叫谷雨学堂。',
    end = '谷雨学堂在六楼。';
  add(start);
  noise.forEach(add);
  add(end);
  const read = () => ({ ...owner, at: at + 1, text: '我上篆刻课得去几楼？' });
  const { result } = await selectMemory({ engine, read: read(), mind: true, reasoner: false });
  assert.equal(result.reason, 'linked_recall');
  assert.deepEqual(
    result.evidence.map((e) => e.text),
    [start, end],
  );
  const verify = () => verifyLinkedAnswer(engine, read(), result.evidence, 'q');
  assert.equal(verify(), '六楼');
  add('其实在七楼。');
  assert.equal(verify(), null);
});

test('a missing source invalidates the proof even when more than 64 unrelated entries follow it', (t) => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const values = [
    '青岭书屋于2024年2月27日开业。',
    '当我说「开业」时，请先列要点。',
    ...noise,
    '青岭书屋每周五休息。',
  ];
  values.forEach((text, at) =>
    engine.write({ ...owner, text, at: at + 1, id: 'm' + at, captureEpisodes: 'conversation' }),
  );
  const read = { ...owner, text: dateQ, at: values.length + 1 };
  const visible = engine.listObservations(read);
  const pair = visible.filter((r) => r.value.includes('青岭书屋'));
  assert.equal(pair.length, 2);
  assert(!visible.some((r) => r.id === 'm1'));
  assert.equal(
    engine.completeLookupSources(read, { anchors: ['青岭书屋'], includeSince: 1 }, pair),
    null,
  );
});

test('a correction without an event name can change a recurring day or a percentage', () => {
  for (const change of [
    '店家说开业当天也算第一天。',
    '这周四店里也休息。',
    '其实是第五个营业日才行。',
    '周三不再休息了。',
    '每周五照常营业。',
    '明天额外闭店一天。',
  ])
    assert.equal(calc(dateQ, [...working, ...noise, change]), undefined, change);
  for (const change of [
    '现在只占两成。',
    '比例不对。',
    '其实是四成半。',
    '后来多来两人。',
    '人员又少了一位。',
  ])
    assert.equal(calc(countQ, [...groups, ...noise, change]), undefined, change);
});

test('common question variants retain all required premises and never accept a single operand', () => {
  const days = [
    '青岭书屋的开业日期是2024年2月27日。',
    '青岭书屋每逢星期五闭店。',
    '青岭书屋开业那天不算在内。',
  ];
  const share = [
    '本次研讨会的助教分成3个小组。',
    '本次研讨会的助教每个小组6个人。',
    '本次研讨会的助教占总人数的三成。',
  ];
  for (const [q, lines, answer] of [
    ['请问，青岭书屋第3个营业日是哪一天？', days, '3月2日'],
    ['青岭书屋的第三个营业日是几号呢？', days, '3月2日'],
    ['本次研讨会有多少人？', share, '60人'],
    ['请问本次研讨会总共有几个人呢？', share, '60人'],
  ]) {
    assert.equal(requiresPlan(q, lines), true, q);
    assert.equal(calc(q, lines), answer, q);
    for (const row of lines) assert.equal(calc(q, [row]), undefined, row);
  }
  for (const s of ['三成多', '将近三成', '三成半', '三四成', '不到三成'])
    assert.equal(calc(countQ, [...share.slice(0, 2), share[2].replace('三成', s)]), undefined, s);
});

test('distinct named events can repeat a role across separated notes without hiding a correction', () => {
  const other = groups.map((s) => s.replace('研讨会', '交流会').replace('六人', '四人'));
  const off = '青岭书屋开业当天不算。';
  const change = '周二写生课比原计划提前一刻钟开课。';
  const mixed = [
    working[0],
    groups[0],
    ...noise,
    other[2],
    groups[1],
    working[1],
    other[1],
    ...noise,
    off,
    groups[2],
    other[0],
    change,
  ];
  assert.equal(calc(dateQ, mixed), '3月2日');
  assert.equal(calc(countQ, mixed), '60人');
  assert.equal(calc('本次交流会一共有多少人？', mixed), '40人');
  for (const withdrawal of ['刚才那条不算。', '上面说错了。', '撤回之前的记录。']) {
    assert.equal(calc(dateQ, [...mixed, withdrawal]), undefined);
    assert.equal(calc(countQ, [...mixed, withdrawal]), undefined);
  }
  assert.equal(calc(countQ, [...mixed, '本次研讨会分会的助教分为三组。']), undefined);
  assert.equal(calc(countQ, [...mixed, '助教实际有4组。']), undefined);
});

test('unrelated numbers cannot displace either budget or stock premise, but subsequent changes veto both', async (t) => {
  for (const [question, start, end, answer, extra] of [
    [
      '按我的预算，这周买菜最多还能花多少钱？',
      '我打算把买菜的钱控制在每周三百元以内。',
      '这周买菜钱已经用掉一百八十元了。',
      '120元',
      '之后又用了10块。',
    ],
    [
      '我的抽屉里还剩多少支画笔？',
      '我的抽屉里原来有12支画笔。',
      '我拿走了其中两支，余下的全在抽屉里。',
      '10支',
      '后来又给了同学一支。',
    ],
  ]) {
    const engine = new MemoryEngine(':memory:', { observationLimit: noise.length + 4 });
    t.after(() => engine.close());
    let i = 0;
    const add = (text) =>
      engine.write({ ...owner, text, at: ++i, id: 'o' + i, captureEpisodes: 'conversation' });
    const read = () => ({ ...owner, at: i + 1, text: question });
    [start, ...noise, end, '南边的第3棵树已经发芽。'].forEach(add);
    const ask = async () =>
      (await selectMemory({ engine, read: read(), mind: true, reasoner: false })).result;
    const hit = await ask();
    assert.deepEqual(
      hit.evidence.map((e) => e.text),
      [start, end],
    );
    const verify = () => verifyLinkedAnswer(engine, read(), hit.evidence, 'q');
    assert.equal(verify(), answer);
    add(extra);
    assert.equal(verify(), null);
    assert.deepEqual((await ask()).evidence, []);
  }
});
