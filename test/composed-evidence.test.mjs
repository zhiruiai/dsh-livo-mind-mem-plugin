import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';
import { calculateEvidence } from '../lib/language/derived-answer.js';

const derive = (q, lines) =>
  calculateEvidence(
    q,
    lines.map((value, at) => ({ value, at })),
  )?.answer;

const scope = { role: 'assistant', subject: 'u', speaker: 'u', audience: ['u'] };
const votes = [
  '这三份海报都参加了评选，极光的票数比晴空多。',
  '海报的最后评选结果，微雨的票数比晴空少。',
];
const query = '三份海报中，得票第二的是哪份？';

async function ask(t, text, lines) {
  const start = new Date(2024, 0, 3, 12).getTime();
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const put = (value, at) =>
    engine.write({
      ...scope,
      text: value,
      at: start + at,
      id: String(at),
      captureEpisodes: 'conversation',
    });
  for (const [i, line] of lines.entries()) put(line, i + 1);
  const read = { ...scope, text, at: start + 20 };
  const { result } = await selectMemory({ engine, read, mind: true, reasoner: false });
  return {
    result,
    put,
    verify: (extra) =>
      verifyLinkedAnswer(
        engine,
        { ...read, ...extra, at: start + (extra?.at ?? 20) },
        result.evidence ?? [],
        'question',
      ),
  };
}

test('two comparisons with a common middle prove one rank in a closed group', async (t) => {
  const { result, put, verify } = await ask(t, query, votes);
  assert.equal(result.reason, 'linked_recall');
  assert.deepEqual(
    result.evidence.map((e) => e.text),
    votes,
  );
  assert.equal(verify(), '晴空');
  assert.equal(verify({ audience: ['u', 'guest'] }), null);
  put('海报评选刚刚重新计票了。', 21);
  assert.equal(verify({ at: 22 }), null);
});

test('rank is independent of statement order and requires one strict chain for this contest', () => {
  for (const [rank, name] of [
    ['一', '极光'],
    ['2', '晴空'],
    ['三', '微雨'],
  ])
    assert.equal(derive(query.replace('二', rank), [...votes].reverse()), name);
  for (const second of [
    votes[1].replace('晴空', '极光'),
    votes[1].replace('微雨', '极光'),
    votes[1].replace('微雨', '晴空'),
    votes[1].replace('票数', '得分'),
    votes[1].replace('海报', '书签'),
    votes[1].replace('少', '一样多'),
    '假如' + votes[1],
    '上次' + votes[1],
    '五份' + votes[1],
    '初赛' + votes[1],
    votes[1].replace('晴空', '晴空和极光'),
    votes[1].replace('微雨', '据说微雨'),
  ])
    assert.equal(derive(query, [votes[0], second]), undefined, second);
  assert.equal(derive(query, ['海报还在计票。', ...votes]), undefined);
});

test('overlap answers pass through the normal selector and expire on a withdrawal or a new week', async (t) => {
  const lines = ['本周五我下午一点到四点有空。', '本周五阿岚14:30到16:15有空。'];
  for (const duration of ['多久', '多长时间']) {
    const { result, put, verify } = await ask(t, '本周五我和阿岚同时有空' + duration + '？', lines);
    assert.equal(result.reason, 'linked_recall');
    assert.equal(verify(), '90分钟');
    assert.equal(verify({ at: 8 * 86400000 }), null);
    put('我没空了。', 21);
    assert.equal(verify({ at: 22 }), null);
  }
});

test('only the exact shared expense and agreed payer count prove a per-person amount', async (t) => {
  const q = '这次春游的租车费我该出多少钱？';
  const lines = ['这次春游，租车费总共540元。', '我和阿夏约好了，这次春游的租车费我们俩平摊。'];
  const { verify, put } = await ask(t, q, lines);
  assert.equal(verify(), '270元');
  assert.equal(derive(q, ['这次春游的租车费我们三人均摊。', lines[0]]), '180元');
  for (const bad of ['上次春游', '这次露营', '别人的春游'])
    assert.equal(derive(q, [lines[0].replace('这次春游', bad), lines[1]]), undefined);
  for (const bad of [
    '他们俩平摊',
    '我们俩大概平摊',
    '我们俩平摊，另加20元',
    '我们俩平摊，但我少出十元',
  ])
    assert.equal(derive(q, [lines[0], lines[1].replace('我们俩平摊', bad)]), undefined, bad);
  assert.equal(derive(q, [lines[0].replace('540', '541'), lines[1]]), undefined);
  put('又多来了一位，重新算。', 21);
  assert.equal(verify({ at: 22 }), null);
});

test('explicit rosters bind both ends of each comparison and the requested direction', async (t) => {
  const roster = '阿星、小金和小梅三人中，谁';
  const lines = ['小梅比小金矮。', '阿星比小金高。'];
  const { verify } = await ask(t, roster + '最矮？', lines);
  assert.equal(verify(), '小梅');
  assert.equal(derive(roster + '最高？', lines), '阿星');
  assert.equal(derive(roster + '身高排第二？', lines), '小金');
  assert.equal(derive(roster + '最重？', lines), undefined);
  assert.equal(derive(roster.replace('阿星', '阿轩') + '最高？', lines), undefined);
  assert.equal(derive(roster + '最高？', ['小梅比小金矮。', '小金比小梅矮。']), undefined);
});

test('a recurring replacement needs the same device, part, period and year, including across December', async (t) => {
  const q = '按计划，我下次几月换净水器滤芯？';
  const lines = ['我家净水器今年十月换了滤芯。', '净水器的滤芯每隔四个月换一次。'];
  const { verify, put } = await ask(t, q, lines);
  assert.equal(verify(), '2月');
  assert.equal(verify({ at: 366 * 86400000 }), null);
  assert.equal(derive(q, [lines[1], lines[0]]), '2月');
  for (const line of [
    '邻居家的净水器今年十月换了滤芯。',
    '我家净水器去年十月换了滤芯。',
    '我家净水器今年十三月换了滤芯。',
    '我家净水器今年十月打算换滤芯。',
    '我家饮水机今年十月换了滤芯。',
    '我家净水器今年十月换了水管。',
  ])
    assert.equal(derive(q, [line, lines[1]]), undefined, line);
  put('已经提前换了。', 21);
  assert.equal(verify({ at: 22 }), null);
});

test('all orders of a three-person comparison agree across statement order and direction', () => {
  const names = ['小卫', '小白', '阿星'];
  const roster = names.join('、') + '三人中，谁身高排第';
  for (const a of names)
    for (const b of names) {
      if (a === b) continue;
      const c = names.find((n) => n !== a && n !== b);
      for (const x of [a + '比' + b + '高', b + '比' + a + '矮'])
        for (const y of [b + '比' + c + '高', c + '比' + b + '矮']) {
          for (const pair of [
            [x, y],
            [y, x],
          ]) {
            assert.deepEqual(
              [1, 2, 3].map((rank) => derive(roster + rank + '？', pair)),
              [a, b, c],
            );
          }
        }
    }
});

test('coincident, nested, disjoint and partially overlapping windows agree with counting minute slots', () => {
  const stamp = (minutes) => new Date(minutes * 60000).toISOString().slice(11, 16);
  const line = (owner, [l, r]) => '今天' + owner + stamp(l) + '到' + stamp(r) + '有空。';
  const windows = [
    [0, 30],
    [10, 20],
    [15, 45],
    [30, 89],
    [45, 90],
    [1438, 1439],
  ];
  for (const a of windows)
    for (const b of windows) {
      const covered = Array.from({ length: a[1] - a[0] }, (_, i) => i + a[0]).filter(
        (i) => i >= b[0] && i < b[1],
      );
      const rows = [line('我', a), line('阿松', b)];
      assert.equal(
        derive('今天我和阿松同时有空多久？', rows),
        covered.length + '分钟',
        rows.join(' '),
      );
    }
});

test('an unnamed override cannot leave a share or availability answer live', async (t) => {
  for (const [q, lines, updates] of [
    [
      '本次团建的场地费我该出多少钱？',
      ['本次团建，场地费共300元。', '本次团建的场地费我们三人平摊。'],
      ['这笔钱我不用出。', '这笔钱由我全部承担。', '这笔钱由对方全包了。'],
    ],
    [
      '周五我和阿岚同时有空多久？',
      ['周五我下午一点到四点有空。', '周五阿岚14:30到16:15有空。'],
      ['我当天不能参加了。', '那个时候我已经有安排了。'],
    ],
  ]) {
    for (const update of updates) {
      const { verify, put } = await ask(t, q, lines);
      assert.ok(verify());
      put(update, 21);
      assert.equal(verify({ at: 22 }), null, update);
      assert.equal(derive(q, [lines[0], update, lines[1]]), undefined, update);
    }
  }
});
test('a weekday without a week number cannot carry a window into next week', async (t) => {
  const { verify } = await ask(t, '周五我和阿岚同时有空多久？', [
    '周五我下午一点到四点有空。',
    '周五阿岚14:30到16:15有空。',
  ]);
  assert.equal(verify(), '90分钟');
  assert.equal(verify({ at: 8 * 86400000 }), null);
});

test('a past first replacement cannot be presented as an upcoming replacement', async (t) => {
  const { verify } = await ask(t, '我下次几月换净水器滤芯？', [
    '我家净水器今年一月换了滤芯。',
    '净水器滤芯每两个月换一次。',
  ]);
  assert.equal(verify(), '3月');
  assert.equal(verify({ at: 180 * 86400000 }), null);
});

test('withdrawing a computed answer must also suppress partial operands and archived questions', async (t) => {
  const cases = [
    [
      '这次春游的租车费我该出多少钱？',
      ['这次春游，租车费总共540元。', '我和阿夏约好了，这次春游的租车费我们俩平摊。'],
      '这笔钱我不用出。',
    ],
    [
      '周五我和阿岚同时有空多久？',
      ['周五我下午一点到四点有空。', '周五阿岚14:30到16:15有空。'],
      '我当天不能参加了。',
    ],
    [
      '我下次几月换净水器滤芯？',
      ['我家净水器今年一月换了滤芯。', '净水器滤芯每两个月换一次。'],
      '时间临时有变。',
    ],
  ];
  for (const [q, lines, withdraw] of cases) {
    for (const history of [[lines[0]], [...lines, q, withdraw]]) {
      const { result } = await ask(t, q, history);
      assert.equal(result.evidence.length, 0, q + ' ' + result.reason);
    }
  }
});

test('a revised class start cannot stand in for the end time or survive a cancellation', async (t) => {
  const q = '周五舞蹈课几点结束？';
  for (const verb of ['', '改到']) {
    const lines = ['周五舞蹈课' + verb + '晚上七点开始。', '舞蹈课每次上90分钟。'];
    const { verify, put } = await ask(t, q, lines);
    assert.equal(verify(), '20:30', verb);
    assert.equal(verify({ at: 8 * 86400000 }), null, 'expired week');
    put('这节课不上了。', 21);
    assert.equal(verify({ at: 22 }), null);
    const { result } = await ask(t, q, [...lines, '这节课不上了。']);
    assert.equal(result.evidence.length, 0, result.reason);
  }
});
test('an explicit finish can still answer a query with only one original record', async (t) => {
  const { result } = await ask(t, '周五舞蹈课几点结束？', ['周五舞蹈课晚上八点结束。']);
  assert.ok(result.evidence.some((e) => e.text.includes('八点')));
});

test('an overnight device interval expires with the local date and requires both records', async (t) => {
  const q = '这次打印机连续运行了多久？';
  const a = '昨晚十一点，我打开了打印机。';
  const b = '今天早上六点，我关掉了打印机。';
  const { verify } = await ask(t, q, [a, b]);
  assert.equal(verify(), '7小时');
  assert.equal(verify({ at: 86400020 }), null);
  for (const rows of [[a], [b], [a, b, q, '那次的时间记错了。']]) {
    const { result } = await ask(t, q, rows);
    assert.equal(result.evidence.length, 0, result.reason);
  }
});

test('an elapsed-time proof cannot drop a device qualifier or an explicit day', async (t) => {
  const q = '空调一共运行了多久？';
  const yesterday = ['我昨天晚上七点打开空调。', '我昨天晚上九点关掉空调。'];
  const today = yesterday.map((s) => s.replace('昨天', '今天'));
  const room = ['客厅的空调19:00启动。', '卧室的空调21:00关机。'];
  for (const [askText, lines] of [
    [q, room],
    [q, room.map((s) => s.replace('的', ''))],
    [q, ['我在客厅打开空调时，钟上显示19:00。', '我在卧室关掉空调时，钟上显示21:00。']],
    ['今天' + q, yesterday],
    ['今天' + q, today.map((s) => s.replace('今天', ''))],
    ['今天' + q, ['昨晚七点，我打开空调。', '今天早上六点，我关掉空调。']],
  ]) {
    const { result, verify } = await ask(t, askText, lines);
    assert.equal(verify(), null, lines.join(' '));
    assert.equal(result.evidence.length, 0, askText);
  }
  for (const [askText, lines] of [
    ['今天' + q, today],
    [q, yesterday],
    ['客厅' + q, ['客厅空调19:00启动。', '客厅空调21:00关机。']],
  ])
    assert.equal((await ask(t, askText, lines)).verify(), '2小时', askText);
});

test('derive sold units only from the same stock and an explicitly closed sale', async (t) => {
  const q = '这次在义卖会上我卖出了多少张明信片？';
  const stock = '周末去义卖会摆摊，我带了四盒明信片，每盒十五张。';
  const close = '收摊时，没卖出的明信片还剩九张。没有赠送，也没有损耗。';
  const { result, verify, put } = await ask(t, q, [stock, close]);
  assert.equal(verify(), '51张');
  assert.equal(result.reason, 'linked_recall');
  assert.deepEqual(
    result.evidence.map((r) => r.text),
    [stock, close],
  );
  assert.equal(verify({ audience: ['u', 'other'] }), null);
  put('刚想起来还送了两张。', 21);
  assert.equal(verify({ at: 22 }), null);
  for (const lines of [
    [close],
    [stock],
    [close, stock],
    [stock, close, '又补了两盒。'],
    [stock.replace('义卖会', '展销会'), close],
    [stock.replace('每盒', '每包'), close],
    [stock, close.replace('九张', '九盒')],
    [stock, close.replace('九张', '七十张')],
    [stock, close.replace('明信片', '贺卡')],
    [stock, close.split('。')[0]],
    [stock, close.replace('没有赠送', '送了两张')],
    [stock, close.replace('没有损耗', '有三张破损')],
  ]) {
    const failed = await ask(t, q, lines);
    assert.equal(failed.verify(), null, lines.join(' '));
    assert.equal(failed.result.evidence.length, 0, lines.join(' '));
  }
});

test('a stated sale is sufficient on its own but an old receipt cannot survive a correction', async (t) => {
  const q = '这次在义卖会上我卖出了多少张明信片？';
  const sale = '这次在义卖会上我卖出了51张明信片。';
  const { result, put, verify } = await ask(t, q, ['天气很好。', sale]);
  assert.equal(verify(), '51张');
  assert.deepEqual(result.evidence.map((r) => r.text), [sale]);
  assert.equal((await ask(t, q, [sale, q])).verify(), '51张');
  assert.equal((await ask(t, q, [sale.replace('51', '52'), sale])).verify(), null);
  put('记错了，应该是十二张。', 21);
  assert.equal(verify({ at: 22 }), null);
  for (const v of ['一百五张', '51盒', '约51张', '51张旧']) {
    assert.equal((await ask(t, q, [sale.replace('51张', v)])).verify(), null, v);
  }
});
