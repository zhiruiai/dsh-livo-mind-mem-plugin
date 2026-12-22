import assert from 'node:assert/strict';
import test from 'node:test';
import { renderMemoryContext } from '../lib/answer/presentation.js';
import { responseContext } from '../lib/harness/plugin.js';
import { directMemoryAnswer } from '../lib/answer/answer-check.js';

const read = (text, quotes, budget = 240) => {
  const result = {
    action: 'explicit',
    reason: 'mind_evidence',
    tentative: true,
    value: null,
    intent: '根据所选来源回答这一事实。',
    evidence: quotes.map((s, i) => ({ id: String(i), at: i + 1, text: s })),
  };
  const data = responseContext(result);
  assert.equal(directMemoryAnswer(text, data), null);
  return renderMemoryContext(data, text, budget);
};

test('use the selected departure and travel time to check the clock without claiming actual arrival', () => {
  const a = '我订的轮渡晚上十一点四十出发。';
  const b = '整段航程需要一个半小时。';
  const q = '按时出发的话，这班船几点到港？';
  const prompt = read(q, [a, b]);
  for (const line of [a, b]) assert(prompt.includes(JSON.stringify(line)));
  assert.match(prompt, /23:40 \+ 90分钟 = 次日01:10/u);
  assert.doesNotMatch(prompt, /已核对的答案|实际到港/u);
});
test('clock arithmetic keeps the direction, midnight and elapsed units explicit', () => {
  for (const [q, a, b, calc] of [
    [
      '我几点应该出门？',
      '演出晚上八点一刻开始。',
      '乘车要提前四十五分钟出门。',
      '20:15 − 45分钟 = 19:30',
    ],
    ['船几点到？', '航程要一个半小时。', '我的船22:45出发。', '22:45 + 90分钟 = 次日00:15'],
    [
      '我最晚几点到会场？',
      '我上午有个报告，约的时间是九点零五分。',
      '需要提前一刻钟到会场。',
      '09:05 − 15分钟 = 08:50',
    ],
    ['前后耗时多少分钟？', '我清晨06:44进门。', '离开时手机显示08:09。', '08:09 − 06:44 = 85分钟'],
    [
      '整理账本一共用了多少分钟？',
      '我晚上十一点五十分开始整理账本。',
      '次日00:19完成。',
      '次日00:19 − 23:50 = 29分钟',
    ],
  ]) {
    assert(read(q, [a, b]).includes(calc), q);
  }
});

test('a time check never supplies missing evidence, clipped input, conflicting clocks or a guessed day', () => {
  const a = '轮渡晚上十一点三十出发。',
    b = '预计航程九十分钟。',
    q = '几点到港？';
  for (const lines of [
    [a, '有时要九十分钟，有时要一小时。'],
    [a, '渡轮晚点了，航程改了九十分钟。'],
    [a, '我朋友的班车耗时九十分钟。'],
    [a, '火车九十分钟后发车。'],
    [a, '航程约九十分钟。'],
    ['轮渡十一点三十出发。', b],
    [a, '手机显示01:10。'],
    [a, '轮渡航程不是九十分钟。'],
    [a, '轮渡航程九十分钟左右。'],
    [a, '开船九十分钟后停靠过，但没到目的地。'],
    ['晚班车24:99出发。', b],
  ])
    assert.doesNotMatch(read(q, lines), /分钟 = | = .*分钟/u, lines.join(' '));
  assert.doesNotMatch(read(q, [a, b], 36), /01:00|90分钟/u);
});
test('only one compatible count may be combined with a unit rate across two supplies', () => {
  const a = '春游用的每盒蜡笔装十二支。';
  const b = '我给春游领了六盒蜡笔，还没拆封。';
  const q = '春游带的蜡笔合起来有多少支？';
  const full = read(q, [a, b]);
  assert.match(full, /6盒 × 12支\/盒 = 72支/u);
  assert.match(
    read('这次做饼干要准备多少克面粉？', ['我每盘饼干要用一百五十克面粉。', '要做四盘饼干。']),
    /4盘 × 150克\/盘 = 600克/u,
  );
  assert.match(
    read('这次采购的果汁一共多少毫升？', ['我买了八瓶果汁。', '每瓶果汁是两百五十毫升。']),
    /8瓶 × 250毫升\/瓶 = 2000毫升/u,
  );
  for (const other of [
    b.replace('蜡笔', '铅笔'),
    b.replace('六盒', '六袋'),
    b.replace('六盒', '五六盒'),
    b.replace('六盒', '六点五盒'),
    b.replace('六盒', '不到六盒'),
    b.replace('领了六盒', '没收到六盒'),
    b.replace('六盒', '六盒半'),
    b.replace('领了六盒', '没买六盒'),
    b.replace('领了六盒', '还欠六盒'),
    b + '但换成了七盒。',
    b + '又买了三盒蜡笔。',
  ]) {
    assert.doesNotMatch(read(q, [a, other]), /×/u, other);
  }
  assert.doesNotMatch(read('春游请了多少人？', [a, b]), /×/u);
});
test('inverse travel and delays use opposite signs and never reuse a clipped operand', () => {
  const pair = ['博物馆导览上午九点十分开始。', '从家里到博物馆，路上要四十五分钟。'];
  const q = '要准时听导览，我最晚几点从家出发？';
  assert.match(read(q, pair), /09:10 − 45分钟 = 08:25/u);
  assert.match(
    read('现在导览几点开始？', [pair[0], '导览延迟了四十五分钟。']),
    /09:10 \+ 45分钟 = 09:55/u,
  );
  assert.doesNotMatch(read('几点从博物馆出发？', ['我上午九点十分出发。', pair[1]]), /分钟 = /u);
  const data = {
    tentative: true,
    selectedSources: true,
    evidence: pair.map((quote, i) => ({ id: 'u' + i, at: i, quote })),
  };
  for (const item of [
    { id: 'u0' },
    { at: 0 },
    { sourceForm: 'excerpt' },
    { quote: '同事：' + pair[1] },
  ]) {
    const partial = { ...data, evidence: [data.evidence[0], { ...data.evidence[1], ...item }] };
    assert.doesNotMatch(renderMemoryContext(partial, q), /08:25|分钟 = /u);
  }
  assert.doesNotMatch(read('你能解释热量的变化吗？', pair), /核算|08:25/u);
});
test('two necessary records can be nominated in either order without exposing an unselected third record', async (t) => {
  const { MemoryEngine } = await import('../lib/memory/engine.js');
  const { selectMemory } = await import('../lib/retrieval/selection.js');
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const scope = { role: 'helper', subject: 'owner', speaker: 'owner', audience: ['owner'] };
  const q = '为听导览我最晚几点出门？';
  const records = [
    '下午三点二十开始导览。',
    '听导览需要提前二十五分钟出门。',
    '下班后看展览是20:00。',
  ];
  records.forEach((text, i) =>
    engine.write({
      ...scope,
      text,
      at: i + 1,
      id: String(i + 1),
      facts: [],
      captureEpisodes: 'conversation',
    }),
  );
  let policy;
  const llm = {
    async *stream(request) {
      const { options } = JSON.parse(request.messages[0].content[0].text);
      policy = request.system;
      const ids = [1, 0].map((i) => options.find((o) => o.value === records[i]).id);
      yield {
        type: 'block-end',
        index: 0,
        block: { type: 'text', text: JSON.stringify({ intent: 'fact', ids }) },
      };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };
  const { result } = await selectMemory({
    engine,
    read: { ...scope, at: 10, text: q },
    mind: true,
    reasoner: false,
    llm,
    provider: 'local',
    model: 'reader',
  });
  const data = responseContext(result, null, new Set(), [], q);
  const prompt = renderMemoryContext(data, q);
  assert.match(prompt, /15:20 − 25分钟 = 14:55/u);
  assert.doesNotMatch(prompt, /看展览|20:00/u);
  assert.match(policy, /跨记录/u);
});

test('reading an indirect identity depends on the earlier attribution, not just a role in the latest record', () => {
  const lines = ['排班定了，林宁管灯光，姜涛管场务。', '管场务的同事收走了我的围巾。'];
  const prompt = read('帮忙保管围巾的同事叫什么名字？', lines);
  assert.match(prompt, /姓名/u);
  assert(prompt.includes(lines[0]) && prompt.includes(lines[1]));
  assert.doesNotMatch(read('那间屋子叫什么名字？', lines), /姓名/u);
  assert.doesNotMatch(read('帮忙保管围巾的同事叫什么名字？', lines.slice(-1)), /姓名/u);
});
test('cross-reading does not manufacture a name or number for unsupported questions', () => {
  const lines = ['蜡笔上都贴了标签。', '每盒装得不一样。'];
  assert.match(read('我一共买了几盒蜡笔？', lines), /不要猜/u);
  assert.doesNotMatch(read('蜡笔颜色有几种，分别是什么？', lines), /数值和单位/u);
});

test('when arithmetic is not verified the reader is asked to distinguish the result from intermediate numbers', () => {
  const times = ['我收拾木料从下午到傍晚。', '院子里中间停电有三十分钟。'];
  const prompt = read('扣除停电时间，这次收拾木料一共用了多久？', times);
  assert.match(prompt, /起止|起点/u);
  assert.doesNotMatch(prompt, / = /u);
  assert.match(
    read('今天装货从几点开始的？', ['装货是在下午五点完工的。', '我花了一段时间才装完。']),
    /倒推/u,
  );
  assert.match(read('书架上一共还剩多少册？', ['我给书架补了几套书。', '有些被拿走了。']), /增减/u);
});
