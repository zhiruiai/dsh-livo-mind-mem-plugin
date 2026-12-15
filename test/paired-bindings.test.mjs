import assert from 'node:assert/strict';
import test from 'node:test';
import { pairedBinding } from '../lib/language/paired-bindings.js';

const observations = (...values) => values.map((value, at) => ({ at, value, id: 'obs' + at }));

function check(q, first, second, answer) {
  const rows = observations(first, second, q);
  for (const input of [rows, [...rows].reverse(), rows.slice(0, 2)]) {
    const result = pairedBinding(q, input);
    assert.equal(result?.answer, answer, q);
    assert.deepEqual(result.evidence, rows.slice(0, 2));
    assert.ok(second.includes(result.answer));
    assert.ok(result.anchors.length > 0 && result.anchors.length <= 2);
    assert.ok(result.anchors.every((a) => a.length > 0 && a.length <= 20));
    assert.ok(result.evidence.every((r) => result.anchors.some((a) => r.value.includes(a))));
  }
}

const bookings = '周末去山城，我订的去程是云海号，返程是松林号。';
const stations = '核对了车票，松林号从清河站发车，云海号从古桥站出发。';
const back = '从山城回来的那天，我应该去哪个车站坐车？';

test('trip direction identifies a service, then the matching terminal and action', () => {
  check(back, bookings, stations, '清河站');
  check('去山城那天，我从哪站上车？', bookings, stations, '古桥站');
  check('去程从哪站出发？', bookings, stations, '古桥站');
  check('返程到达哪个站？', bookings, '松林号到达明江站，云海号抵达小城站。', '明江站');
  check(
    '回程在哪个码头登船？',
    '回程坐风铃号，去程乘坐寒露号。',
    '寒露号从长岛码头启航，风铃号从白沙码头开船。',
    '白沙码头',
  );
  for (const q of [
    '从江城回来，我从哪站出发？',
    '如果' + back,
    '回程在哪站下车？',
    '去程从哪个机场起飞？',
    '我从哪站出发？',
  ])
    assert.equal(pairedBinding(q, observations(bookings, stations))?.answer, undefined, q);
});

const gifts = '昨天挑了两张购物卡，月亮图案那张我留着用，星星那张送给了表哥。';
const balances = '查了两张卡的余额，星星那张还剩十五元，月亮那张还有26.50元。';
const q = '刚才查下来，表哥的购物卡里还有多少钱？';

test('item labels preserve the exact amount, classifier and unit', () => {
  check(q, gifts, balances, '十五元');
  check('我的购物卡余额是多少？', gifts, balances, '26.50元');
  check('表哥的购物卡有多少积分？', gifts, '月亮那张有十积分，星星那张有六积分。', '六积分');
  check(
    '小齐的游泳券还能用几次？',
    '两份游泳券，粉色那份归小齐，蓝色那份给了小周。',
    '蓝色那份剩下八次，粉色那份还剩两次。',
    '两次',
  );
  check(
    '小叶的笔记本放在哪里？',
    '新买的两本笔记本，银杏那本是小叶的，松树那本是小吴的。',
    '银杏那本放在左边抽屉，松树那本收在书柜。',
    '左边抽屉',
  );
  for (const question of [
    '表姐的购物卡余额是多少？',
    '表哥的会员卡还有多少钱？',
    '表哥的购物卡还剩几次？',
  ])
    assert.equal(pairedBinding(question, observations(gifts, balances))?.answer, undefined);
});

test('reject competing, revoked, private, partial and mismatched bindings', () => {
  for (const extra of [
    '表哥的购物卡已停用。',
    '购物卡余额请保密。',
    '别再提两张卡的余额。',
    '星星那张已撤销。',
    '两张购物卡，月亮那张归表哥，星星那张归我。',
    '星星那张还剩二十三元。',
    '星星那张的密码是abc。',
  ])
    assert.equal(pairedBinding(q, observations(gifts, balances, extra)), 'conflict', extra);
  for (const extra of ['返程已取消。', '松林号改从白桥站发车。', '山城的行程别再提。'])
    assert.equal(pairedBinding(back, observations(bookings, stations, extra)), 'conflict', extra);
  for (const sources of [
    [gifts],
    [balances],
    ['听说' + gifts, balances],
    [gifts.replace('我留着用', '归表哥'), balances],
    [gifts, balances.replace('星星那张', '星星那份')],
    [gifts, balances.replace('星星那张', '大星星那张')],
    [gifts, balances.replace('星星那张', '月亮那张')],
    [gifts, balances.replace('两张卡', '两张门票')],
    [gifts, balances.replace('星星那张还剩', '星星那张积分还剩')],
    [gifts, balances.replace('十五元', '可能有十五元')],
    [gifts, balances.replace('查了', '验证码为123，查了')],
  ])
    assert.equal(pairedBinding(q, observations(...sources))?.answer, undefined, sources.join(' '));
});
