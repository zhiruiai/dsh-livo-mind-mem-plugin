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
    '这次网购我家留下多少公斤橙子？',
    ['网购时我下单两箱橙子。', '农场说橙子一箱净重八斤。', '给隔壁阿姨送了三斤橙子，别的都留下。'],
    '邻居在超市买回两公斤橙子。',
  ],
  [
    '按原配方做这罐杏酱还缺多少克砂糖？',
    [
      '按原配方做杏酱，先称好五百克杏肉。',
      '原配方里杏肉和砂糖按重量三比一来调。',
      '家里的砂糖只剩八十克。',
    ],
    '隔壁的砂糖还有两百克。',
  ],
  [
    '爸最后拿到几块绿豆饼？',
    ['昨天给爸买了两盒绿豆饼。', '绿豆饼一盒装六块。', '路上吃掉两块，余下的饼才留给爸。'],
    '妹妹带回家四块松糕。',
  ],
  [
    '按阿敏的计划去剧院，我俩最晚几点出门？',
    [
      '周一的歌剧定在晚上八点开场。',
      '阿敏想在歌剧开始前半小时赶到剧院。',
      '我俩去剧院路上要四十分钟。',
    ],
    '小唐跟朋友约在周六九点去剧院。',
  ],
  [
    '师傅几月几号来换我家的纱窗？',
    [
      '七月五日我挑了纱窗。',
      '挑纱窗那天就给我家下单了。',
      '下单七天后我家的纱窗送到。',
      '我家纱窗送到的次日师傅上门更换。',
    ],
    '朋友给她家订的纱窗约在七月十日更换。',
  ],
  [
    '姨妈送的那只鸟现在归谁喂？',
    [
      '上回姨妈送了我一只白翅膀的小鸟。',
      '家里的鸟中，白翅膀的是团团，蓝翅膀的是圆圆。',
      '爸爸喂团团，妹妹喂圆圆。',
    ],
    '我在公园看到一只蓝色的小鸟。',
  ],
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
  [
    '余下的茉莉绿茶可以灌几瓶？',
    ['茉莉绿茶一共泡了2升。', '我倒了两杯，每杯200毫升。', '余下的装进便携瓶，一瓶装400毫升。'],
    '我给家人盛了两碗绿豆汤。',
  ],
  [
    '松林民宿是几月几号退房？',
    ['松林民宿订了8月3日入住。', '开始只订了两晚。', '临走又续了三晚才退房。'],
    '上次出差住了四晚。',
  ],
  [
    '我哪天能收到木雕？',
    ['木雕将在5月6日上漆。', '上漆3天后才能发货。', '发货后还要两天才到。'],
    '木匠要去城里挑木料。',
  ],
  [
    '学院演出的领舞叫什么名字？',
    ['学院演出的领舞穿了一件湖蓝礼服。', '那件湖蓝礼服的主人是乐队的鼓手。', '鼓手叫小慧。'],
    '演奏笛子的姑娘名叫小安。',
  ],
];

test('a repeated bridge or ambiguous extension cannot complete a sequence', async () => {
  for (const [index, rival] of [
    [15, '另一间屋也订了四晚。'],
    [16, '花瓶要等上漆五天后再送走。'],
    [17, '另一支乐队的鼓手叫小江。'],
  ]) {
    const [q, lines] = examples[index];
    const rows = archive([...lines, rival]);
    assert.ok(!(await linkedNeighbours(q, rows, config)));
    assert.ok(!(await linkedNeighbours(q, rows.toReversed(), config)));
  }
});

test('a named second product or two possible allocations cannot fill a missing receipt', async () => {
  const [q, [start, , end]] = examples[14];
  for (const middle of [
    ['橙汁倒了两杯，每杯200毫升。'],
    ['我倒了两杯，每杯200毫升。', '我倒了三杯，每杯150毫升。'],
  ]) {
    assert.ok(!(await linkedNeighbours(q, archive([start, ...middle, end]), config)));
  }
});

test('a competing rate or two plausible abbreviated recipients prevent completion', async () => {
  for (const [i, rival] of [
    [0, '橙子一箱有十斤。'],
    [2, '我给爸又带了五块饼。'],
  ]) {
    const [q, lines] = examples[i];
    const rows = archive([...lines, rival]);
    for (const order of [rows, rows.toReversed()])
      assert.ok(!(await linkedNeighbours(q, order, config)));
  }
});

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

for (const [text, lines] of [examples[0], examples[8]]) {
  test('an intervening private withdrawal vetoes the entire group for ' + text, async (t) => {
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
}
