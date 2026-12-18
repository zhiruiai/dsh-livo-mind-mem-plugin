import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';
import { aliasAssignment } from '../lib/language/alias-assignments.js';
import { quantityAnswer } from '../lib/language/quantities.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';

const rows = (...items) => items.map((value, at) => ({ value, at }));
const roster = '大家都用代号，郑宇叫“海风”，李周叫“平原”。';
const jobs = '本次展览的分工如下，平原负责向每位观众发卡，海风讲解。';
const who = '这次展览负责向观众发卡的志愿者的真名是什么？';
const stock = '我出差时带了两箱新画册，每箱有九本。我把这些画册都放在柜子里了。';
const gift = '整理书柜，我把带来这批新画册里的五本送给了学生，剩下的全放进了一个空纸袋。';
const count = '纸袋里装了几本新画册？';
const price = '周三我和朋友拼单买海报，大号海报每张九块，小号海报每张三块，免运费。';
const bill = '周三那单我自己要了两张小号的、一张大号的。朋友只要了一张小号的。我们各付各的。';
const cost = '周三买海报我自己该付多少钱？';

test('two-hop names require a unique alias, matching event and exact job', () => {
  assert.equal(aliasAssignment(who, rows(roster, jobs, who)).answer, '李周');
  for (const items of [
    [roster, jobs.replace('展览', '聚会')],
    [roster, jobs.replace('发卡', '发票')],
    [roster.replace('海风', '平原'), jobs],
    [roster.replace('郑宇', '李周'), jobs],
    [roster, jobs.replace('讲解', '向观众发卡')],
    [roster, '如果' + jobs],
    [roster, jobs, '人员又有调整。'],
  ])
    assert.equal(aliasAssignment(who, rows(...items)), undefined);
});

test('shared baskets require separate payment, matching day, product class and units', () => {
  assert.equal(quantityAnswer(cost, rows(price, bill)).answer, '15元');
  for (const items of [
    [price, bill.replace('各付各的', '平分费用')],
    [price, bill.replace('周三', '周四')],
    [price, bill.replace('两张', '两枚')],
    [price.replace('免运费', '运费三块'), bill],
    [price, bill.replace('小号', '中号')],
    [price, bill.replace('朋友', '室友')],
  ])
    assert.equal(quantityAnswer(cost, rows(...items)), undefined);
  assert.equal(quantityAnswer(count, rows(stock, gift)).answer, '13本');
  assert.equal(quantityAnswer(count, rows(stock, gift.replace('新画册', '旧画册'))), undefined);
});

test('joined evidence must still be complete and visible when emitting the answer', async (t) => {
  for (const [a, b, text, answer] of [
    [roster, jobs, who, '李周'],
    [stock, gift, count, '13本'],
    [price, bill, cost, '15元'],
    [
      '我为仓库里的每台机器都装了三块电池。',
      '我的仓库里共有八台机器。',
      '我为仓库里的机器总共装了几块电池？',
      '24块',
    ],
    [
      '我为绘画课买了四十二张素描纸。',
      '绘画课上我画速写用掉了十六张素描纸，剩下的全收起来了。',
      '绘画课后我收起来的素描纸有多少张？',
      '26张',
    ],
    ['我为展会领了八板同款徽章。', '这批徽章每板含五枚。', '我一共领了几枚徽章？', '40枚'],
    [
      '夜班车定在19:05发车。',
      '夜班车要求乘客提前一刻钟检票。',
      '我需要几点检票乘坐夜班车？',
      '18:50',
    ],
    [
      '我的理发卡初始可以使用十五次。',
      '开卡以来，我只用这张卡理了三次发。',
      '我的理发卡还能用多少次？',
      '12次',
    ],
  ]) {
    const engine = new MemoryEngine(':memory:');
    t.after(() => engine.close());
    const user = { role: 'test', speaker: 'me', subject: 'me', audience: ['me'] };
    const write = (value, at) =>
      engine.write({ ...user, id: 'd' + at, at, text: value, captureEpisodes: 'conversation' });
    write(a, 1);
    write(b, 2);
    const read = { ...user, at: 3, text };
    const { result } = await selectMemory({ engine, read, mind: true, reasoner: false });
    assert.equal(result.reason, 'linked_recall', text);
    assert.equal(verifyLinkedAnswer(engine, read, result.evidence, 'id'), answer);
    const context = {
      reason: result.reason,
      verifiedLink: { question: text, answer },
      evidence: result.evidence.map((e) => ({ ...e, quote: e.text })),
    };
    assert.ok(renderMemoryContext(context, text).includes(answer));
    if (text !== who) assert.match(renderMemoryContext(context, text), /依据上述规则计算/u);
    assert.equal(verifyLinkedAnswer(engine, read, result.evidence.slice(0, 1), 'id'), null);
    write('撤销之前说过的内容。', 4);
    assert.equal(verifyLinkedAnswer(engine, { ...read, at: 5 }, result.evidence, 'id'), null);
  }
});
