import assert from 'node:assert/strict';
import test from 'node:test';
import {
  connectedChain,
  linkedSources,
  readingPath,
  sameEvent,
} from '../lib/retrieval/evidence-pair.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';

test('a swap stays before its consequences regardless of similarity order', () => {
  const q = '紫罗兰最后送去了哪家店？';
  const notes = [
    '紫罗兰贴圆签，风信子贴方签。',
    '装箱前我把两盆花的标签对调了。',
    '小乔带走了贴方签的花，小唐拿了贴圆签的花。',
    '小乔送去北店，小唐送去南店。',
  ];
  const render = (order, at, budget) =>
    renderMemoryContext(
      {
        tentative: true,
        selectedSources: true,
        sourceOrder: 'relevance',
        evidence: order.map((i) => ({ id: 's' + i, at: at?.[i] ?? i + 1, quote: notes[i] })),
      },
      q,
      budget,
    );
  for (const order of [
    [0, 2, 3, 1],
    [3, 1, 2, 0],
  ]) {
    const text = render(order);
    assert.equal(
      text,
      '用户先后说过（按时间顺序）：' + notes.map((s) => JSON.stringify(s)).join('\n'),
    );
    assert.equal(render(order, undefined, [...text].length - 1), '');
    assert.doesNotMatch(render(order, [1, 2, 2, 3]), /按时间顺序/u);
  }
});

test('each hop needs an unambiguous full identifier, including outside the shortlist', () => {
  const q = '我订的乐谱放在哪儿？';
  const rows = ['我订的乐谱订单号是 A382。', 'A382 对应 B561。', 'B561 存在北门。'];
  assert(connectedChain(q, rows, [...rows, 'C561 存在西门。']));
  for (const conflict of ['A382 对应 D733。', 'B561 存在西门。'])
    assert(!connectedChain(q, rows, [...rows, conflict]));
  const unrelated = [rows[0], rows[1], 'C561 存在西门。'];
  assert(!connectedChain(q, unrelated, unrelated));
  const tickets = [rows[0], 'A382 对应 287号号码牌。', '287号号码牌存在北门。'];
  assert(connectedChain('乐谱的号码牌放在哪儿？', tickets, [...tickets, '395号号码牌存在西门。']));
});

test('a description of accompanying a team or its leader is not a conflicting team name', () => {
  assert(sameEvent(['明天我跟队走山路。', '明天报名跟队去郊游。', '登山队的领队是小舟。']));
  assert(!sameEvent(['下周我跟队游览。', '朝阳队七点出发。', '青石队六点出发。']));
});

test('a prior occurrence can answer an explicit retrospective question only', () => {
  const a = '我的陶壶贴着云朵标签。';
  const b = '上次整理时云朵标签归杜叔保管。';
  for (const rows of [
    [a, b],
    [b, a],
  ]) {
    assert.deepEqual(linkedSources('上回我的陶壶交给谁保管？', [a], rows), [b]);
    assert.deepEqual(linkedSources('这次我的陶壶交给谁保管？', [a], rows), []);
  }
});

test('a rare multiword bridge survives a competing topic on the second hop', () => {
  const q = '我最喜欢的那杯咖啡叫什么？';
  const pair = ['这家咖啡店里我最喜欢的咖啡盛在青瓷杯里。', '我给白瓷杯里的咖啡加了肉桂粉。'];
  const bridge = '我给那杯青瓷杯里的咖啡放了冰糖薄荷。';
  const end = '咖啡店这杯放了冰糖薄荷的咖啡是拿铁。';
  const rows = [...pair, bridge, end, '加了肉桂粉的咖啡是美式。'];
  for (const values of [rows, rows.toReversed()])
    assert.deepEqual(linkedSources(q, pair, values), [bridge, end]);
  assert(!linkedSources(q, pair, rows.concat('冰糖薄荷的记录已经撤回。')).includes(end));
});

test('coded links never use a numeric suffix or another route with similar digits', () => {
  const q = '我的画册送到哪里了？';
  for (const [code, rival] of [
    ['K96', 'K960'],
    ['夜17路', '17路'],
    ['GD-151', 'GF-151'],
    ['27号柜', '127号柜'],
  ]) {
    const a = '我把画册交给了' + code + '。',
      b = code + '归杉林组管理。',
      c = '杉林组负责送到绿园。';
    const other = rival + '归石桥组管理。';
    assert.deepEqual(linkedSources(q, [a], [a, b, other]), [b]);
    assert.deepEqual(linkedSources(q, [a], [a, other]), []);
    assert.deepEqual(linkedSources(q, [a], [a, b, code + '的分配已撤回。']), []);
    assert.deepEqual(readingPath(q, [c, b, a])?.pivots, [code, '杉林组']);
    assert.equal(readingPath(q, [c, b.replace(code, rival), a]), undefined);
  }
});

test('a repeated shop needs an independent product and a single assignment', () => {
  const q = '上回给书房换的那款地毯，商家让我用什么清洁？';
  const start = '书房换的地毯是在云杉家居订的。';
  const order = '我在云杉家居下单选了竹纤维。';
  const answer = '云杉家居的商家说清洁竹纤维要用棉布。';
  const other = '云杉家居商家说短绒可以用毛刷清洁。';
  const group = [start, order, answer, other];
  for (const lines of [group, group.toReversed(), [other, order, start, answer]]) {
    const path = readingPath(q, lines);
    assert.deepEqual(
      path?.order.map((i) => lines[i]),
      [start, order, answer],
    );
    assert.deepEqual(path?.pivots, ['云杉家居', '竹纤维']);
    const display = (budget) =>
      renderMemoryContext(
        {
          selectedSources: true,
          tentative: true,
          sourceOrder: 'relevance',
          evidence: lines.map((quote, i) => ({
            id: String(i),
            at: i + 1,
            quote,
            sourceForm: 'whole',
          })),
        },
        q,
        budget,
      );
    const full = display();
    const expected = [start, order, answer, other].map((s) => JSON.stringify(s)).join('\n');
    assert.equal(full, expected);
    assert.equal(display([...full].length), expected);
    assert.equal(display([...full].length - 1), '');
  }
  for (const conflict of [
    order.replace('竹纤维', '短绒'),
    answer.replace('棉布', '纸巾'),
    '云杉家居的订单已经取消。',
  ])
    assert.equal(readingPath(q, [start, order, answer, conflict]), undefined);
});

test('a description ending with 的队 is not a team name and group numbers match in full', () => {
  assert(sameEvent(['荷塘线的队是小孟带的。', '小孟带的队从南门进。']));
  assert(!sameEvent(['飞燕队从东门出。', '白云队从西门出。']));
  const q = '我的印刷品送到哪儿？';
  const first = '我的印刷品编在第二批。';
  const target = '第二批存到绿柜。';
  const similar = '第十二批存到蓝柜。';
  assert.deepEqual(linkedSources(q, [first], [first, target, similar]), [target]);
  assert.deepEqual(linkedSources(q, [first], [first, similar]), []);
});

test('a shared question word completes a name only when both originals contain it', () => {
  const q = '上回帮我修好相机快门的师傅，我在微信里给他备注了什么名字？';
  const start = '上回我的快门是在数码城的青禾相机修好的。';
  const bridge = '我在青禾相机那单是丁师傅接的。';
  const end = '微信里丁师傅的备注是老丁修相机。';
  const noise = '数码城的华光相机安排了林师傅来换家里镜头的胶圈。';
  for (const lines of [
    [noise, start, bridge, end],
    [end, bridge, start, noise],
  ]) {
    const path = readingPath(q, lines);
    assert.deepEqual(path.pivots, ['青禾相机', '丁师傅']);
    const prompt = renderMemoryContext(
      {
        tentative: true,
        selectedSources: true,
        sourceOrder: 'relevance',
        evidence: lines.map((quote, i) => ({
          quote,
          id: String(i),
          at: i + 1,
          sourceForm: 'whole',
        })),
      },
      q,
    );
    assert.equal(prompt.split('\n').length, lines.length);
    assert(lines.every((line) => prompt.includes(line)));
    assert(
      prompt.indexOf(start) < prompt.indexOf(bridge) &&
        prompt.indexOf(bridge) < prompt.indexOf(end) &&
        prompt.indexOf(end) < prompt.indexOf(noise),
    );
  }
  const rival = bridge.replace('丁师傅', '丁师兄');
  assert(!readingPath(q, [start, rival, end])?.pivots.includes('丁师傅'));
});

test('opposed locations do not form a bridge through their shared prefix', () => {
  const q = '平时帮我遛狗的邻居最爱吃哪种水果？';
  const rows = [
    '住我家正楼下的韩齐最爱吃芒果。',
    '住在我家正楼上的男生叫林源。',
    '林源最喜欢吃的水果是山竹。',
    '住在姑姑家对门的男生叫梁恺。',
  ];
  assert.equal(readingPath(q, rows), undefined);
});

test('a verbose destination does not reverse the question’s starting point', () => {
  const question = '我给表姐的礼物在哪家超市等快递员取？';
  const item = '我给表姐寄的是一套茶具。';
  const parcel = '那套茶具我装进了印着松树的纸盒。';
  const shop = '印着松树的纸盒我放在金桥超市等快递员取。';
  const other = '寄给同事的礼物里装的是书签。';
  for (const lines of [
    [shop, other, parcel, item],
    [item, parcel, other, shop],
  ]) {
    const path = readingPath(question, lines);
    assert.deepEqual(
      path?.order.map((i) => lines[i]),
      [item, parcel, shop],
    );
    assert.deepEqual(path.pivots, ['茶具', '印着松树的纸盒']);
  }
  const competing = '表姐的茶具在东海超市。';
  assert.equal(readingPath(question, [shop, competing, parcel, item]), undefined);
});

test('the full role distinguishes a deputy and the explicit name can be outside the dictionary', () => {
  const q = '帮我修好木琴的人，我欠他什么？';
  const event = '木琴是合唱团团长帮我修好的。';
  const roster = '我们合唱团的团长叫陆昕。';
  const loan = '陆昕借给我的调音器，我还没还他。';
  const deputy = '修理钢琴的是合唱团副团长。';
  for (const lines of [
    [event, loan, deputy, roster],
    [roster, deputy, event, loan],
  ]) {
    const path = readingPath(q, lines);
    assert.deepEqual(
      path?.order.map((i) => lines[i]),
      [event, roster, loan],
    );
    assert.deepEqual(path.pivots, ['合唱团团长', '陆昕']);
    const prompt = renderMemoryContext(
      {
        tentative: true,
        selectedSources: true,
        sourceOrder: 'relevance',
        evidence: lines.map((quote, i) => ({ quote, id: 'id' + i, at: i + 1 })),
      },
      q,
    );
    assert.equal(prompt.split('\n').length, lines.length);
    assert(
      prompt.indexOf(event) < prompt.indexOf(roster) &&
        prompt.indexOf(roster) < prompt.indexOf(loan),
    );
    assert(prompt.includes(deputy));
    const simple = renderMemoryContext(
      {
        tentative: true,
        selectedSources: true,
        sourceOrder: 'relevance',
        evidence: [loan, event, roster].map((quote, i) => ({ id: 'id' + i, at: i + 1, quote })),
      },
      q,
    );
    assert.equal(simple, [event, roster, loan].map((s) => JSON.stringify(s)).join('\n'));
  }
  for (const other of ['合唱团团长叫林清。', '陆昕借给我一副耳机。', '更正，木琴没有修好。'])
    assert.equal(readingPath(q, [event, roster, loan, other]), undefined);
});
