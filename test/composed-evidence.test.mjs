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

async function ask(t, text, lines, start = new Date(2024, 0, 3, 12).getTime()) {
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
    later: async (at) =>
      (
        await selectMemory({
          engine,
          read: { ...read, at: start + at },
          mind: true,
          reasoner: false,
        })
      ).result,
    verify: (extra) =>
      verifyLinkedAnswer(
        engine,
        { ...read, ...extra, at: start + (extra?.at ?? 20) },
        result.evidence ?? [],
        'question',
      ),
  };
}

test('fee-first questions require an exact total, a matching charge and an equal split', async (t) => {
  const q = '我该分摊多少车费？';
  const total = '车费一共120元。';
  const split = '算上我，一共四个人，大家约好平摊车费。';
  const { verify, put } = await ask(t, q, [total, split]);
  assert.equal(verify(), '30元');
  assert.equal(derive('每人要出多少车费？', ['四人均摊车费。', total]), '30元');
  assert.equal(derive('车费每人出多少钱？', [total, '车费由我们四人平摊。']), '30元');
  assert.equal(derive(q, [total, '四人均摊车费。']), undefined);
  assert.equal(derive(q, [total, '我们四人平摊餐费。']), undefined);
  assert.equal(derive(q, [total, '我们四个人平摊车费。']), '30元');
  for (const s of [
    '四个人平摊餐费。',
    '他们四人平摊车费。',
    '我们四人分摊车费。',
    '四人平摊车费，我不算。',
  ]) {
    assert.equal(derive(q, [total, s]), undefined, s);
  }
  assert.equal(derive(q, ['车费总共123元。', split]), undefined);
  assert.equal(derive(q, ['我上次的车费一共120元。', split]), undefined);
  put('又来了一人，之前说的作废。', 21);
  assert.equal(verify({ at: 22 }), null);
});

test('inventory ties an explicit issue to the batch, its product and unit', async (t) => {
  const q = '我准备的卡片还剩多少张？';
  const stock = '我给研讨会准备了五包卡片，每包装着十张。';
  const issued = '我今天给参会的老师发掉了其中的十三张卡片。';
  const { verify, put } = await ask(t, q, [stock, issued]);
  assert.equal(verify(), '37张');
  assert.equal(derive(q, [stock, '我发出了其中的九张卡片。']), '41张');
  for (const bad of ['十三张门票', '十三包卡片', '五十一张卡片', '大约十三张卡片']) {
    assert.equal(derive(q, [stock, issued.replace('十三张卡片', bad)]), undefined, bad);
  }
  assert.equal(derive(q, [stock, issued.replace('发掉', '没发掉')]), undefined);
  assert.equal(derive(q, [stock.replace('每包', '每箱'), issued]), undefined);
  assert.equal(derive(q.replace('准备', '采购'), [stock, issued]), undefined);
  assert.equal(derive(q, [stock.replace('研讨会', '两个组各'), issued]), undefined);
  assert.equal(derive(q, [stock.replace('研讨会', '同学们各'), issued]), undefined);
  put('我还丢了一张。', 21);
  assert.equal(verify({ at: 22 }), null);
});

test('a same-day ticket and a personal arrival offset share an event and destination', async (t) => {
  const q = '我打算今晚几点到剧场？';
  const ticket = '我订了今晚八点半开演的话剧票。';
  const target = '我打算在话剧开演前四十五分钟到达剧场。';
  const { verify, put } = await ask(t, q, [ticket, target]);
  assert.equal(verify(), '19:45');
  assert.equal(verify({ at: 86400000 }), null);
  for (const bad of ['明晚八点半开演的话剧', '今晚八点半开演的音乐剧', '今晚八点半结束的话剧']) {
    assert.equal(derive(q, [ticket.replace('今晚八点半开演的话剧', bad), target]), undefined, bad);
  }
  assert.equal(derive(q, [ticket, target.replace('剧场', '停车场')]), undefined);
  assert.equal(derive(q, [ticket, target.replace('我打算', '他打算')]), undefined);
  assert.equal(derive(q, [ticket, target.replace('四十五分钟', '二十一个小时')]), undefined);
  put('演出时间改了。', 21);
  assert.equal(verify({ at: 22 }), null);
});

test('a description joins an exact assignment to a unique person in a parallel roster', async (t) => {
  const list = '我有两位同事，阿月负责录音，阿河负责剪辑。';
  const outing = '我周三要和负责录音的同事一起去拿设备。';
  const q = '我周三要跟谁去拿设备？';
  const { verify, put } = await ask(t, q, [outing, list]);
  assert.equal(verify(), '阿月');
  for (const bad of [
    list.replace('剪辑', '录音'),
    list.replace('录音', '录音审核'),
    list.replace('同事', '室友'),
    list.replace('负责录音', '不再负责录音'),
  ]) {
    assert.equal((await ask(t, q, [bad, outing])).verify(), null, bad);
  }
  assert.equal((await ask(t, q, [list, outing.replace('周三', '周四')])).verify(), null);
  put('拿设备的人换了。', 21);
  assert.equal(verify({ at: 22 }), null);
});

test('packing after an explicit reservation requires a whole number of full boxes', async (t) => {
  const q = '我装了多少盒点心？';
  const stock = '我做了四十块点心，准备装礼盒。';
  const rule = '我留下四块，剩下的点心每六块装一盒。';
  const { verify } = await ask(t, q, [stock, rule]);
  assert.equal(verify(), '6盒');
  assert.equal(derive('我装了几盒点心？', [stock, rule.replace('六块', '五块')]), undefined);
  assert.equal(derive(q, [stock, rule.replace('点心', '曲奇')]), undefined);
  assert.equal(derive(q, [stock, rule.replace('四块', '四盒')]), undefined);
  assert.equal(derive(q, [stock, rule.replace('每', '最多每')]), undefined);
  assert.equal(derive(q, [stock, '我留下四块。']), undefined);
});

test('task handoffs match both the exact job and a single described team member', async (t) => {
  const roster = '我带着两位队友训练，沈月拍照片，江宁录视频。';
  const handoff = '我把今晚安排座位的任务交给了录视频的那位队友。';
  const q = '今晚谁安排座位？';
  const { verify } = await ask(t, q, [roster, handoff]);
  assert.equal(verify(), '江宁');
  assert.equal(verify({ at: 86400000 }), null);
  for (const bad of ['录视频', '没拍照片', '录视频花絮']) {
    assert.equal((await ask(t, q, [roster.replace('拍照片', bad), handoff])).verify(), null);
  }
  assert.equal((await ask(t, q, [roster, handoff.replace('安排座位', '搬桌子')])).verify(), null);
});

test('a staffing change invalidates the original partner and modifiers cannot become names', async (t) => {
  const list = '我有两位同学，林青负责拍照，吴波负责剪辑。';
  const outing = '我今天跟负责拍照的同学一起去公园。';
  const q = '我今天跟谁一起去公园？';
  const { verify, put } = await ask(t, q, [list, outing]);
  assert.equal(verify(), '林青');
  put('林青今天请假，吴波代替她。', 21);
  assert.equal(verify({ at: 22 }), null);
  for (const token of ['只', '仅', '专门', '独自', '主要', '暂时']) {
    assert.equal(
      (await ask(t, q, [list.replace('林青', '林青' + token), outing])).verify(),
      null,
      token,
    );
  }
});

test('an actor can be identified by a unique parallel predicate across two observations', async (t) => {
  const q = '谁帮我修了相机？';
  const list = '合影时，小辛拿三脚架，阿明拿反光板。';
  const action = '散场后，拿反光板的那个人留下来帮我修相机。';
  const { verify, result, put } = await ask(t, q, [list, action]);
  assert.equal(verify(), '阿明');
  assert.equal(result.evidence.length, 2);
  put('后来是小田临时顶替阿明。', 3);
  assert.equal(verify(), null);
  assert.equal(
    (
      await ask(t, '哪位同事给我送了雨伞？', [
        '同组的林波负责日程安排，周林负责场地布置。',
        '负责场地布置的同事给我送了雨伞。',
      ])
    ).verify(),
    '周林',
  );
  for (const lines of [
    [list, action.replace('相机', '手机')],
    [list, action.replace('拿反光板', '拿板')],
    [list.replace('三脚架', '反光板'), action],
    [list.replace('阿明', '阿明也'), action],
    [list.replace('阿明', '某人'), action],
    [list.replace('阿明', '今天'), action],
    [list.replace('阿明', '有人'), action],
    [list.replace('阿明', '另一位'), action],
    [list.replace('阿明', '女生'), action],
    [list, action.replace('散场后', '假如散场后')],
    [list, action, '阿明没来。'],
    [list, action, '散场后，还有小林帮我修了相机。'],
    [list, action.replace('那个人', '一个人')],
    [list.replace('小辛', '阿明'), action],
    [list, action.replace('留下来', '打算')],
  ])
    assert.equal((await ask(t, q, lines)).verify(), null, JSON.stringify(lines));
});

test('an expense qualified by its event cannot borrow another outing or count outsiders', async (t) => {
  const fee = '夏令营的交通费';
  const lines = [fee + '合计180元。', fee + '由参加的六个人均摊。'];
  const q = fee + '每人要出多少元？';
  assert.equal((await ask(t, q, lines)).verify(), '30元');
  assert.equal(derive(q, [lines[0], lines[1].replace('夏令营', '冬令营')]), undefined);
  assert.equal(derive(q.replace('每人', '我'), lines), undefined);
  assert.equal(derive(q, [lines[0], lines[1].replace('参加的', '部分')]), undefined);
  assert.equal(derive(q, [lines[0].replace('180', '181'), lines[1]]), undefined);
});

test('the requested day period constrains a computed endpoint in either direction', async (t) => {
  const lines = ['我的讲座从上午九点二十分开始。', '讲座全程六十分钟，中途不休息。'];
  const q = '讲座在上午几点几分结束？';
  assert.equal((await ask(t, q, lines)).verify(), '10:20');
  assert.equal(derive(q.replace('上午', '下午'), lines), undefined);
  assert.equal(derive(q, [lines[0].replace('九', '十一'), lines[1]]), undefined);
  assert.equal(derive(q, [lines[0], lines[1].replace('不休息', '另休息半小时')]), undefined);
  const end = ['培训班在下午四点二十分结束。', '培训班持续了七十分钟。'];
  assert.equal(derive('培训班是下午几点开始的？', end), '15:10');
  assert.equal(derive('培训班是上午几点开始的？', end), undefined);
});

test('a withdrawal is bound to a single location, item and unit, including a zero balance', async (t) => {
  const q = '器材室里还剩多少个头盔？';
  const initial = '器材室原来存着二十八个头盔。';
  const taken = '我从器材室取走了十一个头盔。';
  const { verify, put } = await ask(t, q, [initial, taken]);
  assert.equal(verify(), '17个');
  put('后来又归还了两个。', 4);
  assert.equal(verify(), null);
  assert.equal(derive(q, [initial, taken.replace('十一', '二十八')]), '0个');
  for (const bad of [
    '我从储物柜取走了十一个头盔。',
    '我从器材室取走了十一箱头盔。',
    '我从器材室取走了十一个护腕。',
    '我从器材室取走了三十个头盔。',
    '我从器材室取走了十一个头盔，又放回两个。',
  ])
    assert.equal(derive(q, [initial, bad]), undefined);
  assert.equal(derive(q, [taken, initial]), undefined);
});

test('a dated actor must share the exact day and action and is rechecked after midnight', async (t) => {
  const q = '昨天是谁给我送的雨伞？';
  const list = '同组的林波负责日程安排，周林负责场地布置。';
  const report = '负责场地布置的同事昨天给我送了雨伞。';
  const { verify } = await ask(t, q, [list, report]);
  assert.equal(verify(), '周林');
  assert.equal(verify({ at: 86400020 }), null);
  for (const other of ['今天', '昨天可能', '昨天打算', '前天', '']) {
    assert.equal((await ask(t, q, [list, report.replace('昨天', other)])).verify(), null);
  }
  assert.equal((await ask(t, q, [list, report.replace('送', '借')])).verify(), null);
});

test('identifying someone by a role requires a common scene, date and unique predicate', async (t) => {
  const q = '谁发了照片？';
  const list = '足球赛上，林青负责拍照，吴波负责剪辑。';
  const report = '足球赛后，负责拍照的同事发了照片。';
  const { verify } = await ask(t, q, [list, report]);
  assert.equal(verify(), '林青');
  for (const [a, b] of [
    [list, report.replace('足球赛', '篮球赛')],
    [list.replace('足球赛上', '去年春游时'), report],
    [list.replace('足球赛上', '上周足球赛时'), report],
    ['林青穿红衣，吴波穿红衣戴帽子。', '穿红衣的同事发了照片。'],
    ['前者穿红衣，吴波穿白衣。', '穿红衣的同事发了照片。'],
    ['路人穿红衣，吴波穿白衣。', '穿红衣的同事发了照片。'],
    ['今天排练时，林青负责拍照，吴波负责剪辑。', '负责拍照的同事发了照片。'],
    ['林青负责拍照，吴波负责拍照和剪辑。', report],
  ])
    assert.equal((await ask(t, q, [a, b])).verify(), null, a + b);
  assert.equal(
    (
      await ask(t, '昨天谁发了照片？', [
        '今天排练时，林青穿红衣，吴波穿白衣。',
        '穿红衣的同事昨天发了照片。',
      ])
    ).verify(),
    null,
  );
  for (const change of ['两个人的任务对调了。', '他们互相调了岗位。', '林青跟吴波的工作互调了。']) {
    assert.equal((await ask(t, q, [list, change, report])).verify(), null, change);
  }
  const midnight = new Date(2026, 0, 3).getTime();
  const changed = await ask(
    t,
    q,
    ['林青穿红衣，吴波穿白衣。', '穿红衣的同事发了照片。'],
    midnight - 2,
  );
  assert.equal(changed.verify(), null);
});

const stops = ['周末我通常去北馆。', '不再去北馆了，改去南馆。', '不再去南馆了，改去西馆。'];

test('a preference has distinct first, previous and current answers with live proof', async (t) => {
  for (const [when, expected] of [
    ['现在', '西馆'],
    ['最早', '北馆'],
    ['上次改之前', '南馆'],
  ]) {
    const { verify, result, put } = await ask(t, '我周末' + when + '通常去哪里？', [
      ...stops,
      '周末我现在去西馆。',
    ]);
    assert.equal(result.reason, 'linked_recall', when);
    assert.equal(verify(), expected, when);
    assert.equal(verify({ audience: ['u', 'guest'] }), null);
    put('刚才说错了，周末的安排取消了。', 21);
    assert.equal(verify({ at: 22 }), null);
  }
  const { verify } = await ask(t, '关于饮料，我现在偏好什么？', [
    '关于饮料，我习惯花茶。',
    '工作日我去书店。',
    '从花茶换成豆浆。',
  ]);
  assert.equal(verify(), '豆浆');
  const quiet = await ask(t, '关于饮料，我现在偏好什么？', [
    '关于饮料，我喜欢花茶。',
    '从花茶换成豆浆。',
  ]);
  assert.equal(quiet.result.action, 'adapt');
  assert.equal(quiet.verify(), null);
  const moved = await ask(t, '现在我周末一般都去哪儿？', [
    '我现在周末一般都去河边。',
    '后来我不去河边了，改去山顶。',
    '从山顶改去球场。',
  ]);
  assert.equal(moved.verify(), '球场');
  const again = await ask(t, '我周末上次改之前通常去哪里？', [...stops, '从西馆换到北馆。']);
  assert.equal(again.verify(), '西馆');
});

test('a detached, ambiguous or qualified preference cannot become a verified answer', async (t) => {
  const q = '我周末现在通常去哪里？';
  for (const lines of [
    [stops[0], stops[2]],
    [stops[0], '工作日我通常去北馆。', ...stops.slice(1)],
    [...stops, '周末我现在去东馆或者书店。'],
    [...stops, '我可能要换到公园。'],
    [...stops, '我不去西馆了。'],
    [...stops, '周末我现在去那里。'],
    [...stops, '周末我现在去西馆的路上。'],
    [...stops, '我不再去西馆了，改去朋友推荐的地方。'],
    [...stops, '刚刚的说法撤回。'],
    [...stops, '今天周末我去公园。'],
  ]) {
    const { verify } = await ask(t, q, lines);
    assert.equal(verify(), null, lines.join(''));
  }
  const { verify } = await ask(t, '我周末最早现在通常去哪里？', stops);
  assert.equal(verify(), null);
});

test('routines separate the day, activity and subject before applying a change', async (t) => {
  const scenes = [
    '周三我一般去春禾厅吃午饭。',
    '后来周三我改去青瓦馆吃午饭。',
    '周四我还是在园区食堂吃午饭。',
  ];
  for (const [q, answer] of [
    ['我现在周三一般去哪家吃午饭？', '青瓦馆'],
    ['周三我最早去哪里吃午饭？', '春禾厅'],
    ['周三我去哪里吃早饭？', null],
    ['周日我去哪里吃午饭？', null],
    ['我周三去哪里？', null],
  ]) {
    const { verify } = await ask(t, q, scenes);
    assert.equal(verify(), answer, q);
  }
  const q = '现在冬天周末我一般去哪儿跑步？';
  const moves = [
    '冬天每到周末我都爱去海边跑步。',
    '我冬天周末的跑步地点已经改成东湖了。',
    '这阵子东湖在维修，我把冬天周末跑步的地方换成了体育馆。',
  ];
  const { verify, put } = await ask(t, q, moves);
  assert.equal(verify(), '体育馆');
  put('最近我不去体育馆了，还没想好冬天周末去哪里跑步。', 21);
  assert.equal(verify({ at: 22 }), null);
  for (const other of [
    '明天周末我去花园跑步。',
    '周末我同事去体育馆跑步。',
    '冬天周末的跑步地点还没定。',
    '我冬天周末可能会去操场跑步。',
  ]) {
    const { verify } = await ask(t, q, [moves[0], other]);
    assert.equal(verify(), null, other);
  }
});

test('different activities remain separate after a change in a parallel context', async (t) => {
  const lines = [
    '我在家做饭时最喜欢听古典乐。',
    '去上班时，我最喜欢听民谣。',
    '我在家做饭时最喜欢听的音乐已经换成了摇滚乐。',
  ];
  for (const [scene, answer] of [
    ['去上班时', '民谣'],
    ['在家做饭时', '摇滚乐'],
    ['去上学时', null],
  ]) {
    const { verify } = await ask(t, '现在' + scene + '我最喜欢听什么音乐？', lines);
    assert.equal(verify(), answer, scene);
  }
});

test('a generic role or an old venue is never evidence of a name or current choice', async (t) => {
  const { unsupportedField } = await import('../lib/answer/answerability.js');
  const q = '寄书给我的人叫什么名字？';
  const relation = '我收到了江南那次的导游寄来的书。';
  assert.equal(unsupportedField(q, relation), '姓名');
  assert.equal(unsupportedField(q, '上回去江南，是小梅带的团。' + relation), '');
  const places = ['周四我一般去北城吃午饭。', '周四我改去南城吃午饭。'];
  const askPlace = '我现在周四一般去哪家吃午饭？';
  for (const update of [
    '周四我可能去东城吃午饭。',
    '周四我改去东城吃午饭了吗？原来的安排作废了。',
    '我周四改去朋友家吃午饭。',
    '我周四通常去东城吃午饭但也可能去西城。',
    '周四我一般去东城吃午饭还是西城吃午饭我还没想好。',
    '我周四通常去东城吃午饭和西城吃午饭。',
  ]) {
    const { verify } = await ask(t, askPlace, [...places, update]);
    assert.equal(verify(), null, update);
  }
  const jump = await ask(t, '我现在周末通常喝什么咖啡？', [
    '周末我一般喝热牛奶。',
    '周末我现在喝果汁。',
  ]);
  assert.equal(jump.verify(), null);
  const vague = await ask(t, '我现在周末最喜欢喝什么？', ['周末我喝白水。', '周末我喝果汁。']);
  assert.equal(vague.verify(), null);
});

test('routine proofs distinguish a one-off trip, a favorite, a category and a withdrawal', async (t) => {
  const a = ['周末我通常去北馆。', '周末我通常去南馆。'];
  for (const end of [
    '我不会再去南馆了。',
    '周末我喜欢去北馆这句话作废。',
    '周末我去了西湖。',
    '我周末不打算再去南馆。',
    '周末去南馆的事已经取消。',
  ]) {
    const { verify } = await ask(t, '我周末通常去哪里？', [...a, end]);
    assert.equal(verify(), null, end);
  }
  const examples = [
    [
      '我周末通常去哪里吃早餐？',
      [...a.map((s) => s.replace('。', '吃早餐。')), '周末我现在改去西馆吃早饭。'],
      '西馆',
    ],
    ['周末我最喜欢去哪里？', ['周末我最喜欢去北馆。', ...a], '北馆'],
    ['周末我喜欢听什么音乐？', ['周末我喜欢听古典音乐。', '周末我喜欢听有声书。'], null],
    ['周末我通常喝什么？', ['周末我通常喝水。', '周末我通常喝咖啡。', '咖啡我已经不喝了。'], null],
  ];
  for (const [q, lines, expected] of examples) {
    const { verify } = await ask(t, q, lines);
    assert.equal(verify(), expected, q);
  }
});

test('only the named work, group, object and completed transfer can identify a colleague', async (t) => {
  const roster = '我们编辑部里，何杉管排版，姚涵负责校对。';
  const sent = '我在样稿里发现了一个漏字，就拍下来发给负责校对的同事。';
  const q = '我把漏字的照片发给了谁？';
  const result = await ask(t, q, [roster, sent]);
  assert.equal(result.verify(), '姚涵');
  for (const lines of [
    [roster.replace('我们', '别人'), sent],
    [roster.replace('何杉管排版', '何杉也负责校对'), sent],
    [roster.replace('校对', '印刷'), sent],
    [roster, sent.replace('拍下来', '打算拍下来')],
    [roster, sent.replace('漏字', '瑕疵')],
    [roster, sent.replace('我在', '同事在')],
    [roster, sent.replace('同事', '同学')],
    [roster, sent, '后来校对换了人。'],
  ])
    assert.equal((await ask(t, q, lines)).verify(), null, lines.join(' '));
});

test('a question can bind a recurring activity absent from the built-in vocabulary', async (t) => {
  for (const activity of ['临摹碑帖', '参加读诗会', '练习滑板', '拍鸟']) {
    const first = '我周六上午一般去彩云台' + activity + '。';
    const noise = '周六下午我喜欢去红松林' + activity + '。';
    const update = '彩云台装修，周六上午的' + activity + '地点已经搬到了花溪公园。';
    const q = '每周六上午我一般去哪儿' + activity + '？';
    const { verify, put } = await ask(t, q, [first, noise]);
    assert.equal(verify(), '彩云台', activity);
    put(update, 21);
    assert.equal(verify({ at: 22 }), null);
    assert.equal((await ask(t, q, [first, noise, update])).verify(), '花溪公园');
    assert.equal((await ask(t, q, [first, noise, '周六上午的活动已取消。'])).verify(), null);
    assert.equal(
      (await ask(t, '每周六上午我一般去哪里排练？', [first, noise, update])).verify(),
      null,
    );
    assert.equal(
      (await ask(t, q, [first, noise, '其实周六上午我已经不去彩云台了。'])).verify(),
      null,
    );
  }
});

test('a revision scoped to the afternoon cannot erase the morning, or the reverse', async (t) => {
  const q = '每周日早上我一般去哪儿打拳？';
  const rows = [
    '我周日早上一般去公园打拳。',
    '周日下午我喜欢去广场打拳。',
    '最近周日下午我不去广场了，改去河边打拳。',
  ];
  assert.equal((await ask(t, q, rows)).verify(), '公园');
  for (const update of [
    '现在我不去公园了，改去东门打拳。',
    '周日早上我不去公园了。',
    '周日早上的地点已经取消。',
    '周日下午改去河边，周日早上也一样。',
  ]) {
    assert.equal((await ask(t, q, [...rows, update])).verify(), null, update);
  }
  const earlier = [
    '我以前每周四晚上都在展厅练舞。',
    '周五晚上我固定去排练室练舞。',
    '展厅装修，周四晚上的练舞地点已经搬到了艺术中心。',
  ];
  assert.equal((await ask(t, '现在周四晚上我去哪儿练舞？', earlier)).verify(), '艺术中心');
});

test('link a recipient through the earlier gift, not through the description of its giver', async (t) => {
  const q = '那本画册我寄给谁了？';
  const received = '我收到两份礼物，丁瑜送了围巾，唐林送了帽子。';
  const sent = '我给送我围巾的同事寄了一本画册。';
  const link = await ask(t, q, [received, sent]);
  assert.equal(link.verify(), '丁瑜');
  assert.equal(link.verify({ audience: ['u', 'guest'] }), null);
  link.put('说错了，是另一位同事。', 21);
  assert.equal(link.verify({ at: 22 }), null);
  assert.equal((await ask(t, q, [received, sent.replace('围巾', '帽子')])).verify(), '唐林');
  const books = '我收到了三本书，小江送了童话，小秦送给我诗集，小白送了画集。';
  const thanks = '我给送给我诗集的同学送了一盒饼干。';
  const other = '这盒饼干我送给了谁？';
  assert.equal((await ask(t, other, [books, thanks])).verify(), '小秦');
  assert.equal((await ask(t, other, [books.replace('三本', '四本'), thanks])).verify(), null);
  assert.equal((await ask(t, other, [books.replace('三本', '两本'), thanks])).verify(), null);
  for (const pair of [
    [sent, received],
    [received.replace('我收到', '我姐姐收到'), sent],
    [received.replace('帽子', '围巾'), sent],
    [received.replace('围巾', '长围巾'), sent],
    [received.replace('送了', '借了'), sent],
    [received, sent.replace('一本', '两本')],
    [received, sent.replace('寄了', '送了')],
    [received, sent.replace('画册', '纪念画册')],
    [received, sent.replace('送我', '送她')],
    [received, sent, '还有一位同事也送了我围巾。'],
  ])
    assert.equal((await ask(t, q, pair)).verify(), null, pair.join(' '));
});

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
  assert.deepEqual(
    result.evidence.map((r) => r.text),
    [sale],
  );
  assert.equal((await ask(t, q, [sale, q])).verify(), '51张');
  assert.equal((await ask(t, q, [sale.replace('51', '52'), sale])).verify(), null);
  put('记错了，应该是十二张。', 21);
  assert.equal(verify({ at: 22 }), null);
  for (const v of ['一百五张', '51盒', '约51张', '51张旧']) {
    assert.equal((await ask(t, q, [sale.replace('51张', v)])).verify(), null, v);
  }
});

test('unrelated property identifiers do not displace a complete conversation proof', async (t) => {
  const rows = [
    [
      '这次在义卖会上我卖出了多少张明信片？',
      ['这次在义卖会上我卖出了51张明信片。'],
      '51张',
      ['明信片编号', 'C98'],
    ],
    [
      '这次在乡村集市上我卖出了多少个杯垫？',
      [
        '周末去乡村集市摆摊，我带了六箱杯垫，每箱十六个。',
        '收摊时，没卖出的杯垫还剩十一个。没有赠送，也没有损耗。',
      ],
      '85个',
      ['行李编号', 'Z29', { text: '我的行李编号是Z29。刚才说的有误。' }],
    ],
    [
      '我需要几点检票乘坐夜班车？',
      ['夜班车定在晚上七点两分发车。', '夜班车要求乘客提前一刻钟检票。'],
      '18:47',
      ['行李编号', 'Z29', { audience: ['u', 'other'] }],
    ],
  ];
  for (const [text, lines, answer, veto] of rows) {
    const db = new MemoryEngine(':memory:');
    t.after(() => db.close());
    lines.forEach((line, i) =>
      db.write({ ...scope, text: line, at: i + 1, id: String(i), captureEpisodes: 'conversation' }),
    );
    const read = { ...scope, text, at: 100 };
    const field = (key, value, extra = {}) => {
      const quote = '我的' + key + '是' + value + '。';
      assert.equal(
        db.write({
          ...scope,
          id: key,
          at: 10,
          text: quote,
          facts: [{ key, value, quote }],
          ...extra,
        }).stored,
        1,
      );
    };
    for (let i = 0; i < 72; i++) field('设备编号' + i, 'BX' + i);
    const { result } = await selectMemory({ engine: db, read, mind: true, reasoner: false });
    const verify = () => verifyLinkedAnswer(db, read, result.evidence, 'q');
    assert.equal(verify(), answer);
    assert.deepEqual(
      result.evidence.map((r) => r.text),
      lines,
    );
    field(...veto);
    assert.equal(verify(), null);
  }
});

test('named event offsets use calendar days, with the stated year and a matching milestone', async (t) => {
  const q = '这次晨星联赛的报名截止日是几月几号？';
  const event = '晨星联赛定在2024年3月2日开赛。';
  const rule = '晨星联赛的报名截止日是开赛日往前推两天。';
  const pair = await ask(t, q, [event, rule]);
  assert.equal(pair.verify(), '2月29日');
  pair.put('联赛赛期有变。', 9);
  assert.equal(pair.verify(), null);
  assert.equal(derive(q, [rule, event.replace('2024', '2100')]), '2月28日');
  assert.equal(derive(q, [event.replace('3月2', '1月1'), rule]), '12月30日');
  assert.equal(derive(q, [event, rule.replace('前', '后')]), '3月4日');
  for (const bad of [
    [event.replace('2024年', ''), rule],
    [event.replace('3月2', '2月31'), rule],
    [event, rule.replace('两天', '两个工作日')],
    [event, rule.replace('开赛', '开幕')],
    [event, rule.replace('晨星', '晨星杯')],
    [event, rule.replace('报名', '交稿')],
    [event, rule, '日程有误。'],
  ])
    assert.equal(derive(q, bad), undefined, bad.join('/'));
});

async function checkTime(t, question, lines, answer, invalid, expires) {
  const { result, verify, put } = await ask(t, question, lines);
  assert.equal(verify(), answer, question);
  assert.equal(result.reason, 'linked_recall');
  assert.deepEqual(
    result.evidence.map((e) => e.text),
    lines,
  );
  assert.equal(verify({ audience: ['u', 'guest'] }), null);
  if (expires) assert.equal(verify({ at: expires * 86400000 }), null);
  put('刚才说的时间记错了。', 21);
  assert.equal(verify({ at: 22 }), null);
  for (const rows of [[lines[0]], [lines[1]], ...invalid]) {
    const bad = await ask(t, question, rows);
    assert.equal(bad.verify(), null, rows.join(' '));
    assert.equal(bad.result.evidence.length, 0, rows.join(' '));
  }
}

test('a short event reference still needs matching full names on the date and rule', async (t) => {
  const q = '那场联赛的报名截止日期是几月几日？';
  const date = '秋季联赛定在二〇二八年三月一日开赛。';
  const rule = '秋季联赛的报名截止日期是开赛日往前推一个自然日。';
  await checkTime(t, q, [rule, date], '2月29日', [
    [date, rule.replace('秋季', '冬季')],
    [date, rule.replace('秋季', '')],
    [date, rule.replace('开赛', '开幕')],
    [date.replace('二〇二八年', ''), rule],
    [date.replace('三月一日', '十三月一日'), rule],
  ]);
});

test('an exact day or week interval without a year must hold in every calendar', async (t) => {
  const q = '合唱团下一次排练是几月几号？';
  const last = '我们合唱团上一次排练是12月29日。';
  const rule = '合唱团固定每两周排练一次。';
  await checkTime(t, q, [last, rule], '1月12日', [
    [last, rule.replace('排练', '演出')],
    [last, rule.replace('两周', '两个工作日')],
    [last, rule.replace('合唱团', '青年合唱团')],
    [last.replace('12月29日', '2月24日'), rule],
    [last.replace('12月29日', '2月29日'), rule],
  ]);
  assert.equal(derive(q, [rule.replace('两周', '七天'), last]), '1月5日');
});

test('the first recurrence expires on the local day after it is due', async (t) => {
  const q = '读书社下一次聚会是几月几日？';
  const rule = '读书社每三天聚会一次。';
  const written = new Date(2026, 4, 1, 12).getTime();
  const expires = new Date(2026, 4, 5).getTime() - written;
  for (const date of ['2026年5月1日', '5月1日']) {
    const last = '读书社上次聚会是' + date + '。';
    for (const pair of [
      [last, rule],
      [rule, last],
    ]) {
      const { verify, later } = await ask(t, q, pair, written);
      assert.equal(verify(), '5月4日');
      assert.equal(verify({ at: expires - 1 }), '5月4日');
      assert.equal(verify({ at: expires }), null);
      assert.equal((await later(9 * 86400000)).evidence.length, 0);
      assert.equal(verify({ at: 365 * 86400000 }), null);
    }
  }
  for (const date of ['2026年5月2日', '2025年5月1日', '5月2日']) {
    const { result } = await ask(t, q, ['读书社上次聚会是' + date + '。', rule], written);
    assert.equal(result.evidence.length, 0, date);
  }
});

test('the date of the last meeting binds the year, independent of when the rule was stored', async (t) => {
  const q = '合唱团下次排练是几月几日？';
  const start = new Date(2025, 11, 31, 12).getTime();
  const offset = (day) => new Date(2026, 0, day).getTime() - start;
  const { put, later } = await ask(t, q, ['合唱团每两天排练一次。'], start);
  put('合唱团上次排练是1月1日。', offset(1));
  assert.equal((await later(offset(3))).reason, 'linked_recall');
  assert.equal((await later(offset(4))).evidence.length, 0);
  const crossing = await ask(t, q, ['合唱团上次排练是12月31日。', '合唱团每两天排练一次。'], start);
  assert.equal(crossing.verify({ at: offset(2) }), '1月2日');
  assert.equal(crossing.verify({ at: offset(3) }), null);
});

test('inclusive calendar validity counts the stated first day exactly once', async (t) => {
  const q = '参观卡最后可以用到几月几号？';
  const issued = '我在二〇二〇年二月二十八日领到了参观卡。';
  const rule = '参观卡从领卡当天算第一天，我一共能用三天。';
  await checkTime(t, q, [issued, rule], '3月1日', [
    [issued, rule.replace('领卡', '激活')],
    [issued, rule.replace('参观卡', '游泳卡')],
    [issued, rule.replace('三天', '三个工作日')],
    [issued, rule.replace('第一天', '第二天')],
    [issued.replace('二十八日', '三十日'), rule],
  ]);
  assert.equal(derive(q, [issued, rule.replace('三天', '一天')]), '2月28日');
});

test('a reschedule within the week needs the matching original weekday and shift', async (t) => {
  const q = '我本周改到周几上围棋课？';
  const original = '我这周的围棋课原定在星期五。';
  const shift = '本周围棋课比原计划往前推两天。';
  await checkTime(
    t,
    q,
    [shift, original],
    '周三',
    [
      [original, shift.replace('两天', '两个工作日')],
      [original, shift.replace('围棋', '象棋')],
      [original, shift.replace('本周', '下周')],
      [original, shift.replace('两天', '五天')],
    ],
    8,
  );
});

test('scheduled arrival requires the same day, event, authority, and reference clock', async (t) => {
  const q = '教练要求我明天几点到场？';
  const start = '明天训练定在下午三点开始。';
  const rule = '教练要求我们在明天训练开始前40分钟到场。';
  await checkTime(
    t,
    q,
    [start, rule],
    '14:20',
    [
      [start, rule.replace('教练', '老师')],
      [start, rule.replace('明天', '今天')],
      [start, rule.replace('开始', '结束')],
      [start, rule.replace('训练', '比赛')],
      [start, rule.replace('分钟', '秒')],
      [start.replace('下午', ''), rule],
    ],
    1,
  );
});

test('both the arrival rule and event clock must name the same team', async (t) => {
  const q = '张教练要求我今天几点签到？';
  const rule = '张教练要求我在今天训练开始前十分钟签到。';
  const start = '今天客队的训练定在下午两点开始。';
  const named = rule.replace('训练', '客队的训练');
  await checkTime(
    t,
    q,
    [named, start],
    '13:50',
    [
      [rule, start],
      [named, start.replace('客队的', '')],
      [start, named.replace('客队', '主队')],
      [start.replace('客队的', '主队的'), rule],
    ],
    1,
  );
});

test('opening hours require the same place, weekday and continuous service', async (t) => {
  const q = '展览馆周二全天开放多久？';
  const start = '展览馆星期二上午九点开馆。';
  const end = '展览馆周二中午不休息，下午四点半闭馆。';
  await checkTime(
    t,
    q,
    [start, end],
    '7小时30分钟',
    [
      [start, end.replace('周二', '周三')],
      [start, end.replace('展览馆', '新展览馆')],
      [start, end.replace('不休息', '休息')],
      [start, end.replace('中午不休息，', '')],
      [start, end.replace('下午四点半', '四点半')],
    ],
    8,
  );
});

test('deduct an included break only once, using the requested units', async (t) => {
  const q = '扣除休息，今天摄影课实际上了几分钟？';
  const span = '今天摄影课一共是一个半小时，包含了休息。';
  const pause = '今天摄影课只休息了一次，休息了十五分钟。';
  await checkTime(
    t,
    q,
    [pause, span],
    '75分钟',
    [
      [span, pause.replace('一次', '两次')],
      [span, pause.replace('摄影', '书法')],
      [span, pause.replace('今天', '昨天')],
      [span, pause.replace('十五分钟', '两小时')],
      [span.replace('包含', '不包含'), pause],
    ],
    1,
  );
  assert.equal(derive(q.replace('几分钟', '多久'), [span, pause]), '1小时15分钟');
});

test('a complete show duration must belong to the same performance', async (t) => {
  const q = '话剧几点结束的？';
  const start = '我订的这场话剧傍晚五点二十分开演。';
  const span = '整场话剧一共两小时零五分钟。';
  await checkTime(t, q, [start, span], '19:25', [
    [start, span.replace('话剧', '歌剧')],
    [start, span.replace('整场', '上半场')],
    [start.replace('傍晚', ''), span],
    [start, span.replace('分钟', '秒')],
  ]);
});

test('an overnight sleep interval needs sleep onset and waking rather than an alarm alone', async (t) => {
  const q = '我这一觉睡了几分钟？';
  const night = '昨晚我十一点半睡着了，半夜没醒。';
  const morning = '今早闹钟在七点一刻响起，我立刻醒了。';
  await checkTime(
    t,
    q,
    [night, morning],
    '465分钟',
    [
      [night, morning.split('，')[0] + '。'],
      [night, morning.replace('我立刻', '过了十分钟才')],
      [night.replace('睡着', '上床'), morning],
      [night.replace('没醒', '醒了两次'), morning],
      [night, morning.replace('今早', '昨早')],
    ],
    1,
  );
});

test('a single statement can give the requested date or time directly', async (t) => {
  for (const [q, line] of [
    ['这次联赛的报名截止日是几月几号？', '这次联赛的报名截止日是6月18日。'],
    ['合唱团下一次排练是几月几号？', '合唱团下一次排练是6月18日。'],
    ['我本周改到周几上围棋课？', '我本周改到周二上围棋课。'],
    ['教练要求我明天几点到场？', '教练要求我明天下午三点到场。'],
    ['参观卡最后可以用到几月几号？', '参观卡最后可以用到6月18日。'],
  ]) {
    const { result } = await ask(t, q, [line]);
    assert.equal(result.evidence[0]?.text, line, q);
  }
});
