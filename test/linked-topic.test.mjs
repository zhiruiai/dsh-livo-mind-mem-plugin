import test from 'node:test';
import assert from 'node:assert/strict';
import { linkedNeighbours } from '../lib/retrieval/linked-neighbours.js';
import { sameEvent } from '../lib/retrieval/evidence-pair.js';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';

const config = { model: 'fixture', url: 'http://127.0.0.1:1/v1/embeddings' };
const archive = (lines) =>
  [...lines, ...Array.from({ length: 90 }, (_, i) => '档案室的第' + i + '份文件。')].map(
    (value, at) => ({ id: '' + at, key: '' + at, at, value }),
  );
const examples = [
  [
    '周日我全天总共开了多少公里？',
    [
      '我家附近的盘山公路一圈是十三公里。',
      '周日上午那趟行车，我沿盘山公路开了两个整圈。',
      '周日下午那趟行车比上午少开了一千米。',
    ],
    '上周末的行车记录统计为十九公里。',
  ],
  [
    '我在社区画展的展架上挂了多少张蓝色剪纸？',
    [
      '社区画展我做的剪纸中四分之一是红色的，剩下全是蓝色的。',
      '画展开幕前我清点了剪纸，红色的有六张。',
      '布展时有两张蓝纸被撕破，余下的蓝纸都挂上了展架。',
    ],
    '我给社区的志愿者送了十瓶汽水。',
  ],
  [
    '我这周上下班一共步行多少公里？',
    [
      '我平时步行上班走三公里，下班就原路走回家。',
      '修路期间这周步行回家要比平时多绕两公里，早上上班照旧。',
      '这周我有三天步行上下班。',
    ],
    '同事小夏家在公园里，每天步行上班只要一公里。',
  ],
  [
    '柳姨给卧室缝的靠垫，还剩多少厘米花布？',
    [
      '柳姨给卧室靠垫买了13米花布。',
      '柳姨这次要给卧室做三对靠垫。',
      '柳姨给卧室做的靠垫每个用布120厘米。',
    ],
    '柳姨做书房靠垫每个用布150厘米。',
  ],
  [
    '东街书屋下次值班是星期几？',
    [
      '东街书屋第一次值班是星期二。',
      '东街书屋每两次值班的日期相差四天。',
      '东街书屋下次值班正好是第五次。',
    ],
    '东街书屋上周末办了两场讲座。',
  ],
  [
    '我家的小橘这袋饲料够吃几整天？',
    ['小橘的新饲料是每袋两千克。', '小橘每天要吃猫粮七十克。', '小橘这一袋猫粮洒了四十克。'],
    '小橘去年每天只吃五十克猫粮。',
  ],
  [
    '戏剧展的音乐会志愿者名单最后归谁保管？',
    [
      '戏剧展的音乐会志愿者名单归指挥保管。',
      '指挥临时有事，换成了弹琵琶的姑娘。',
      '弹琵琶的姑娘叫小余，吹笛子的是小杜。',
    ],
    '弹钢琴的姑娘叫小琴。',
  ],
  [
    '周三下午的星河工坊用了多少张彩纸？',
    [
      '周三下午星河工坊先领了三包彩纸。',
      '星河工坊彩纸每包有十张。',
      '星河工坊周三下午剩了四张彩纸。',
    ],
    '周三上午星河工坊剩了两张彩纸。',
  ],
];

for (const [query, lines, rival] of examples) {
  test('keep the original evidence scoped for ' + query, async () => {
    const rows = archive([lines[0], rival, ...lines.slice(1)]);
    for (const order of [rows, rows.toReversed()]) {
      const result = await linkedNeighbours(query, order, config);
      assert.deepEqual(
        result?.evidence.map((e) => e.value),
        lines,
      );
    }
    assert.equal(
      await linkedNeighbours(query, rows, { ...config, url: 'https://example.org' }),
      undefined,
    );
    const correction = archive([...lines, '撤回，' + lines[1]]);
    assert.ok(!(await linkedNeighbours(query, correction, config)));
  });
}

test('a duty is not a class name, while explicit class and team names stay separate', () => {
  assert.ok(sameEvent(['社区值班的日期', '下次值班的日期']));
  assert.equal(sameEvent(['木棉班新名单', '青禾班新名单']), false);
  assert.equal(sameEvent(['红队的节目', '绿队的节目']), false);
});

test('an intervening private withdrawal vetoes the entire quantity group', async (t) => {
  const [text, lines] = examples[2];
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const owner = { role: 'assistant', subject: 'u', speaker: 'u', audience: ['u'] };
  const write = (text, at, facts = []) =>
    engine.write({
      ...owner,
      text,
      id: 'm' + at,
      at,
      captureEpisodes: 'conversation',
      facts,
    });
  for (const row of archive(lines)) write(row.value, 2 * row.at + 1);
  const read = { ...owner, text, at: 201 };
  const ask = async () =>
    (
      await selectMemory({
        engine,
        read,
        semantic: config,
        privateArchive: true,
        mind: true,
        evidenceSelector: false,
        reasoner: false,
      })
    ).result;
  assert.deepEqual(
    (await ask()).evidence.map((e) => e.text),
    lines,
  );
  write('小橘的猫粮重量记错了。', 4, [
    { kind: 'preference', mode: 'adapt', key: 'hidden', value: '取消' },
  ]);
  assert.ok(!engine.listObservations(read).some((r) => r.id === 'm4'));
  assert.deepEqual((await ask()).evidence, []);
});
