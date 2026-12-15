import assert from 'node:assert/strict';
import test from 'node:test';
import { revisedFact } from '../lib/language/revised-facts.js';

const history = (...values) => values.map((value, at) => ({ at, value, id: 'm' + at }));
function check(text, rows, answer, source = rows.at(-1)) {
  const result = revisedFact(text, rows);
  assert.equal(result?.answer, answer, text);
  assert.strictEqual(result.evidence[0], source);
  assert.ok(source.value.includes(result.answer));
  assert.ok(result.anchors.length && result.anchors.length <= 2);
  assert.ok(
    result.anchors.every((term) => term.length && term.length <= 20 && source.value.includes(term)),
  );
  assert.deepEqual(revisedFact(text, rows.toReversed()), result);
}

test('a reassigned number keeps the facility, item and owner together', () => {
  const rows = history('我在攀岩馆租用了9号寄存柜。', '门锁坏了，攀岩馆给我换到了B-52号寄存柜。');
  const text = '我在攀岩馆的寄存柜现在是几号？';
  check(text, rows, 'B-52号');
  check('我原来用的攀岩馆寄存柜是几号？', rows, '9号', rows[0]);
  for (const q of [
    '我的寄存柜现在是几号？',
    text.replace('攀岩馆', '训练馆'),
    text.replace('寄存柜', '座位'),
  ]) {
    assert.equal(revisedFact(q, rows)?.answer, undefined);
  }
  for (const value of [
    '攀岩馆给我朋友换到了11号寄存柜。',
    '我在攀岩馆，训练馆给我换到了11号寄存柜。',
    '攀岩馆给我换到了11号座位，寄存柜照旧。',
  ])
    assert.equal(revisedFact(text, history(value))?.answer, undefined);
  check('我的工位现在是几号？', history('我的工位改成了41号。'), '41号');
  assert.equal(
    revisedFact('我的工位现在是几号？', history('给我换到16号工位。'))?.answer,
    undefined,
  );
});

test('an ordinal destination needs the correction to concern the very same journey', () => {
  const rows = history(
    '我记得自己第二次出差去了厦门。',
    '我核对了行程才发现记错了。第二次出差我去的是泉州，厦门是第三次。',
  );
  const text = '我第二次出差去了哪里？';
  check(text, rows, '泉州');
  check(
    '我首次单独出游去了哪个城市？',
    history('更正一下，我首次单独出游的目的地是南宁。'),
    '南宁',
  );
  for (const q of [
    text.replace('第二', '第三'),
    text.replace('出差', '旅行'),
    text.replace('我', '我姐姐'),
    '我原来以为第二次出差去了哪里？',
  ]) {
    assert.equal(revisedFact(q, rows)?.answer, undefined);
  }
  for (const value of [
    '我记错了，梁欢第二次出差去了衢州。',
    '我记错了，我第二次出差去了衢州和绍兴。',
    '我记错了。第一次出差我去了衢州。我第二次出差去了绍兴。',
    '我第二次出差去了衢州，第三次我改去了宜昌。',
  ])
    assert.equal(revisedFact(text, history(value))?.answer, undefined);
});

test('a rename is distinct from a change to another attribute', () => {
  const rows = history(
    '我给刚领养的鹦鹉起名叫小青。',
    '我把鹦鹉的名字改为了栗子，笼子也换成了白色。',
  );
  const text = '我家鹦鹉现在叫什么？';
  check(text, rows, '栗子');
  check('我的鹦鹉最初叫什么名字？', rows, '小青', rows[0]);
  check('我的读书会的名称是什么？', history('我的读书会已经改名为晴窗。'), '晴窗');
  assert.equal(
    revisedFact(
      '我的鹦鹉最初叫什么名字？',
      history('我的鹦鹉叫青草。', '更正一下，我的鹦鹉叫青梅。'),
    ),
    'conflict',
  );
  for (const value of [
    '我把鹦鹉的笼子改成了黄色。',
    '我把弟弟的鹦鹉改名叫红豆。',
    '我把鹦鹉改成了山雀。',
    '我给鹦鹉取名叫青豆，又把仓鼠改名叫花卷。',
  ])
    assert.equal(revisedFact(text, history(value))?.answer, undefined);
});

test('a handover belongs to one complete task, including its action', () => {
  const rows = history(
    '早会上，顾遥负责整理访谈，宋洁负责剪辑访谈。',
    '我们决定把整理访谈的工作转交给林沐，顾遥改去整理照片。',
  );
  const text = '现在谁负责整理访谈？';
  check(text, rows, '林沐');
  check('整理访谈现在由谁负责？', rows, '林沐');
  check('最初谁负责整理访谈？', rows, '顾遥', rows[0]);
  check(text, history('整理访谈改由罗曼负责。'), '罗曼');
  check('目前谁负责更换灯泡？', history('更换灯泡改由汪山负责。'), '汪山');
  check(text, history('彭朗接替徐驰负责整理访谈。'), '彭朗');
  for (const q of [
    text.replace('整理', '剪辑'),
    text.replace('访谈', '访谈录'),
    '下周谁负责整理访谈？',
    '帮我问问现在谁负责整理访谈？',
  ]) {
    assert.equal(revisedFact(q, rows)?.answer, undefined);
  }
  for (const value of [
    '安排过整理访谈的事，大家决定把剪辑访谈的工作交给苏米。',
    '大家决定把整理访谈记录的工作交给苏米。',
    '请把整理访谈的工作交给苏米。',
    '整理访谈改由文茵和宋洁负责。',
  ])
    assert.equal(revisedFact(text, history(value))?.answer, undefined);
});

test('ordering requires an explicit later revision and ignores stored read-only questions', () => {
  const text = '我的蓝牙音箱现在叫什么名字？';
  const change = '我把蓝牙音箱的名字改成了星河。';
  const next = '我的蓝牙音箱改叫春水。';
  for (const other of [
    '蓝牙音箱的改名撤回了。',
    '我没有给蓝牙音箱改名。',
    '我的蓝牙音箱叫小熊。',
    '蓝牙音箱的名字待定。',
    '蓝牙音箱的名字有变。现在叫什么？',
  ]) {
    assert.equal(revisedFact(text, history(change, other)), 'conflict', other);
    check(text, history(change, other, next), '春水');
  }
  const tied = history(change, next);
  tied[1].at = tied[0].at;
  assert.equal(revisedFact(text, tied), 'conflict');
  const rows = history(change, next, text);
  check(text, rows, '春水', rows[1]);
  assert.equal(revisedFact(text, history(change + '后来又改成了清风。')), 'conflict');
});

test('no quoted, hypothetical, protected, scheduled or action-bearing row supplies a correction', () => {
  const query = '现在谁负责布置展厅？';
  const change = '布置展厅改由夏祺负责。';
  for (const value of [
    '冯杰：' + change,
    '这是他写的“' + change + '”',
    '假如条件允许，' + change,
    '有人说，' + change,
    '从明天开始，' + change,
    '从周五起，' + change,
    '先保密。' + change,
    change + '记得转发给大家。',
    change + '门禁码是4107。',
    change + '这个分工取消了。',
  ])
    assert.equal(revisedFact(query, history(value))?.answer, undefined, value);
});
