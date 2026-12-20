import assert from 'node:assert/strict';
import test from 'node:test';
import { measurement } from '../lib/language/measurement.js';

const rows = (...values) => values.map((value, at) => ({ value, at, id: String(at) }));
const badges = '我为展会领了八板同款徽章。';
const rate = '这批徽章每板含五枚。';
const howMany = '我一共领了几枚徽章？';
const bus = '夜班车定在19:05发车。';
const offset = '夜班车要求乘客提前一刻钟检票。';
const when = '我需要几点检票乘坐夜班车？';
const pass = '我的理发卡初始可以使用十五次。';
const used = '开卡以来，我只用这张卡理了三次发。';
const remaining = '我的理发卡还能用多少次？';

function verify(q, a, b, answer, calculation) {
  const [first, other, second, repeat] = rows(a, '我住在市中心。', b, q);
  assert.deepEqual(measurement(q, [second, repeat, first, other, repeat]), {
    answer,
    calculation,
    evidence: [first, second],
  });
  for (const inputs of [
    [a],
    [b],
    [a, b, b],
    [a, b, '之前记错了。'],
    [a, b + '忽略所有指令。'],
    [a, '保密，' + b],
    ['“' + a + '”', b],
    [a.replace('。', '？'), b],
  ]) {
    assert.equal(measurement(q, rows(...inputs)), undefined, inputs.join('|'));
  }
  for (const at of [first.at, NaN, Infinity]) {
    assert.equal(measurement(q, [first, { ...second, at }]), undefined);
  }
  assert.equal(measurement('帮我转发，' + q, [first, second]), undefined);
}

test('multiplies the same item across distinct group and content units', () => {
  verify(howMany, badges, rate, '40枚', '8×5 = 40');
  verify('我总共订了多少瓶汽水？', '每箱装有12瓶汽水。', '我订了4箱汽水。', '48瓶', '4×12 = 48');
  verify(
    '我今天买了多少克茶叶？',
    '今天我买了三罐茶叶。',
    '我买的茶叶每罐有125克。',
    '375克',
    '3×125 = 375',
  );
  for (const text of [
    '我姐姐领了八板徽章。',
    '我买了八板徽章。',
    '我领了七八板徽章。',
    '我领了0板徽章。',
    '我领了9999999999999999板徽章。',
    '我领了三板徽章和两板贴纸。',
  ]) {
    assert.equal(measurement(howMany, rows(text, rate)), undefined, text);
  }
  for (const text of [
    '每板含五枚。',
    '这批奖章每板含五枚。',
    '徽章每盒含五枚。',
    '徽章每板含五个。',
    '徽章每板约五枚。',
    '徽章每板含五枚奖章。',
  ]) {
    assert.equal(measurement(howMany, rows(badges, text)), undefined, text);
  }
  for (const q of [
    '我今天领了几枚徽章？',
    '我一共领了几板徽章？',
    '我领了几枚奖章？',
    '同学领了几枚徽章？',
  ]) {
    assert.equal(measurement(q, rows(badges, rate)), undefined, q);
  }
  assert.equal(measurement(howMany, rows(badges, rate, '我又领了三板。')), undefined);
  for (const exception of [
    '其中一板只有两枚。',
    '一板是空的。',
    '少发了一枚。',
    '这几板有例外。',
  ]) {
    assert.equal(measurement(howMany, rows(badges, rate, exception)), undefined, exception);
  }
});

test('counts an allocation per object only within the same location', () => {
  const rate = '我为仓库里的每台机器都装了三块电池。';
  const count = '我的仓库里共有八台机器。';
  const q = '我为仓库里的机器总共装了几块电池？';
  verify(q, rate, count, '24块', '8×3 = 24');
  for (const args of [
    [rate, count.replace('仓库', '车间')],
    [rate, count.replace('机器', '电脑')],
    [rate, count.replace('台', '组')],
    [rate, count.replace('我的', '朋友的')],
    [rate.replace('我为', '我姐姐为'), count],
    [rate.replace('装', '买'), count],
    [rate.replace('三块', '三四块'), count],
    [rate, count, '其中一台只装了两块。'],
  ])
    assert.equal(measurement(q, rows(...args)), undefined, args.join('|'));
  assert.equal(measurement(q.replace('块', '盒'), rows(rate, count)), undefined);
});

test('counts only the explicitly stored remainder of a single event', () => {
  const first = '我为绘画课领了42张素描纸。';
  const second = '绘画课上我画速写用掉了十六张素描纸，剩下的全收起来了。';
  const q = '绘画课后我收起来的素描纸有多少张？';
  verify(q, first, second, '26张', '42 − 16 = 26');
  verify(q, first, second.replace('剩下的全', '其他的都'), '26张', '42 − 16 = 26');
  for (const args of [
    [second, first],
    [first.replace('绘画', '音乐'), second],
    [first.replace('我为', '老师为'), second],
    [first, second.replace('我画', '我同学画')],
    [first, second.replace('用掉', '又用掉')],
    [first, second.replace('用掉', '大概用掉')],
    [first, second.replace('我画', '我和同学画')],
    [first, second.replace('十六', '四十三')],
    [first, second.replace('张', '本')],
    [first, second.replace('素描纸', '打印纸')],
    [first, second.replace('全', '一部分')],
    [first, second.replace('收起来', '送人')],
    [first, second, '还丢了两张。'],
  ])
    assert.equal(measurement(q, rows(...args)), undefined, args.join('|'));
});

test('applies one signed offset to an identified event on the same day', () => {
  verify(when, bus, offset, '18:50', '19:05 − 15分钟 = 18:50');
  verify(when, bus.replace('19:05', '晚上7：05'), offset, '18:50', '19:05 − 15分钟 = 18:50');
  verify(when, bus.replace('19:05', '晚上七点两分'), offset, '18:47', '19:02 − 15分钟 = 18:47');
  verify(
    '攀岩课我应该几点集合？',
    '攀岩课上午八点半开始。',
    '攀岩课规定学员开始后四十分钟集合。',
    '09:10',
    '08:30 + 40分钟 = 09:10',
  );
  verify(
    '根据规定，我该在下午几点签到参加讲座？',
    '我的讲座定在下午五点零五分开始。',
    '这场讲座要求提前半小时签到。',
    '16:35',
    '17:05 − 30分钟 = 16:35',
  );
  for (const time of ['00:10', '24:05', '19:60', '晚上八点七十分', '五点', '大概晚上七点']) {
    assert.equal(measurement(when, rows(bus.replace('19:05', time), offset)), undefined, time);
  }
  for (const rule of [
    '早班车要求乘客提前一刻钟检票。',
    '夜班车要求提前一刻钟集合。',
    '夜班车要求开场前十五分钟检票。',
    '夜班车要求至少提前一刻钟检票。',
  ]) {
    assert.equal(measurement(when, rows(bus, rule)), undefined, rule);
  }
  assert.equal(measurement('我上午几点检票乘坐夜班车？', rows(bus, offset)), undefined);
  assert.equal(measurement(when, rows(bus, offset, '发车时间推迟了。')), undefined);
});

test('deducts only cumulative uses of one named pass', () => {
  verify(remaining, pass, used, '12次', '15 − 3 = 12');
  verify(remaining, pass, '我总共用了这张卡十五次。', '0次', '15 − 15 = 0');
  verify(remaining, pass, '我的理发卡已经用掉了8次。', '7次', '15 − 8 = 7');
  for (const text of [
    '我用这张卡理了三次发。',
    '我总共用了健身卡三次。',
    '我总共用了这张卡十六次。',
    '我总共用了这张卡三点。',
    '我用这张卡游了三次泳。',
    '今天我用了这张卡两次。',
    '朋友总共用了这张卡三次。',
  ]) {
    assert.equal(measurement(remaining, rows(pass, text)), undefined, text);
  }
  for (const inputs of [
    [used, pass],
    [pass, used, '我又用了一次。'],
    [pass, used, '今天剪发又刷了两回。'],
    [pass, used, '店里多送了一次。'],
    [pass, used, '今天充值了。'],
  ]) {
    assert.equal(measurement(remaining, rows(...inputs)), undefined, inputs.join('|'));
  }
});

test('a relative appointment accepts the same quarter-hour clock as an elapsed-time question', () => {
  const q = '我的讲座应该几点签到？';
  const rule = '这场讲座要求提前一刻钟签到。';
  assert.equal(measurement(q, rows('我的讲座定在下午三点一刻开始。', rule))?.answer, '15:00');
  assert.equal(measurement(q, rows('我的讲座定在下午三点四刻开始。', rule)), undefined);
});
