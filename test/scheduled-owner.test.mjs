import assert from 'node:assert/strict';
import test from 'node:test';
import { roleAssignment } from '../lib/language/role-assignments.js';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';

const q = '你还记得我把粉笔盒交给谁了吗？';
const list = '我们班这周的值日表排好了，周一是小秦，周二是小梁。';
const sent = '我把粉笔盒交给了周二值日的同学。';
const rows = (...lines) => lines.map((value, i) => ({ value, at: i + 1 }));

test('match the weekday and role of the recipient regardless of listing and retrieval order', () => {
  for (const [roster, transfer, question, name] of [
    [list, sent, q, '小梁'],
    [list.replace('小梁', '周宁'), sent, q, '周宁'],
    [list.replace('周二', '周日'), sent.replace('周二', '星期天'), q, '小梁'],
    [list, sent.replace('周二', '星期一'), q, '小秦'],
    [list.replace('小秦', '小赵').replace('小梁', '小秦'), sent, q, '小秦'],
    [
      '我们部门本周值班安排：星期五是李敏，星期四是郑心。',
      '我把登记本递给了周五值班的同事。',
      '我把登记本递给了谁？',
      '李敏',
    ],
  ]) {
    const history = rows(roster, '我刚去超市买了水果。', transfer);
    for (const order of [history, history.toReversed()]) {
      const result = roleAssignment(question, order);
      assert.equal(result?.answer, name);
      assert.deepEqual(result.evidence, [history[0], history[2]]);
    }
  }
});

test('a roster cannot imply a transfer to a different person, role, week or object', () => {
  for (const lines of [
    [sent, list],
    [list],
    [sent],
    [list, sent.replace('周二', '周三')],
    [list, sent.replace('值日', '值班')],
    [list, sent.replace('同学', '同事')],
    [list, sent.replace('我把', '他把')],
    [list, sent.replace('粉笔盒', '钥匙')],
    [list, sent.replace('交给', '借给')],
    [list, sent.replace('我把', '我可能把')],
    [list, sent.replace('周二', '上周二')],
    [list.replace('这周', '上周'), sent],
    [list.replace('周一', '周二'), sent],
    [list.replace('小梁', '待定'), sent],
    [list.replace('小梁', '没人'), sent],
    [list.replace('小梁', '小梁吧'), sent],
    [list, sent, '我们组这周的值日表，周二是王雷。'],
    [list, sent, '周二改成小林了。'],
    [list, sent, '前面说的作废。'],
    [list, sent, '刚才的交接不对。'],
    [list, sent, '我把粉笔盒给了小林。'],
  ])
    assert.equal(roleAssignment(q, rows(...lines))?.answer, undefined, lines.join(''));
});

test('recheck the live roster before delivery and expire it on the next local week', async (t) => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const scope = { role: 'assistant', subject: 'u', speaker: 'u', audience: ['u'] };
  const date = new Date(2025, 0, 8, 12).getTime();
  const write = (text, i) =>
    engine.write({ ...scope, text, at: date + i, id: 'm' + i, captureEpisodes: 'conversation' });
  write(list, 1);
  write(sent, 2);
  const read = { ...scope, text: q, at: date + 3 };
  const { result } = await selectMemory({ engine, read, mind: true, reasoner: false });
  assert.equal(result.reason, 'linked_recall');
  const verify = (at) => verifyLinkedAnswer(engine, { ...read, at }, result.evidence, 'question');
  assert.equal(verify(read.at), '小梁');
  assert.equal(verify(date + 7 * 86400000), null);
  write('刚才的安排撤回。', 4);
  assert.equal(verify(date + 5), null);
});
