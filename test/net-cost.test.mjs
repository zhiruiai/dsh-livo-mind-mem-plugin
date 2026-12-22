import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateEvidence, requiresPlan } from '../lib/language/derived-answer.js';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';

const advance = [
  '手工课的材料费每人十八元，报名的一共有九个人。',
  '店家收款时给我们整单减了十二元，大家让我先垫上这笔材料费。',
  '这节手工课我需要垫付多少元？',
  '150元',
  '18 × 9 − 12 = 150',
];
const refund = [
  '之前我们四家一起买菜，一共付了三百六十元，说好最后各家平摊。',
  '商家后来退回了四十元缺货款，除此之外没有别的费用。',
  '算上退款，这次买菜每家实际出了多少钱？',
  '80元',
  '(360 − 40) ÷ 4 = 80',
];
const scope = { role: 'private', speaker: 'me', subject: 'me', audience: ['me'] };
async function check(t, text, lines, answer, formula) {
  const rows = lines.map((value, i) => ({ value, at: i + 1 }));
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  for (const { value, at } of rows) {
    engine.write({ ...scope, text: value, at, id: String(at), captureEpisodes: 'conversation' });
  }
  const read = { ...scope, text, at: rows.length + 1 };
  const { result } = await selectMemory({ engine, read, mind: true, reasoner: false });
  const verify = (context) => verifyLinkedAnswer(engine, context, result.evidence, 'question');
  assert.equal(verify(read), answer ?? null);
  const proof = calculateEvidence(text, rows);
  assert.equal(proof?.answer, answer);
  if (!answer) return;
  assert.equal(proof.calculation, formula);
  assert.equal(requiresPlan(text), true);
  assert.equal(result.reason, 'linked_recall');
  assert.deepEqual(
    result.evidence.map((e) => e.text),
    lines,
  );
  assert.equal(verify({ ...read, audience: ['me', 'guest'] }), null);
  engine.write({
    ...scope,
    at: read.at,
    id: 'correction',
    text: '刚才那笔金额有误。',
    captureEpisodes: 'conversation',
  });
  assert.equal(verify({ ...read, at: read.at + 1 }), null);
}
for (const [a, b, q, answer, formula] of [
  advance,
  refund,
  [
    '这次徒步的保险费每人25元，参加的总共有6人。',
    '商家结账时给我们整单减免了30元，我先垫付了这笔保险费。',
    '这次徒步我实际垫了多少钱？',
    '120元',
    '25 × 6 − 30 = 120',
  ],
  [
    '我们3个人一起订餐，总共付了117元，约好每人均摊。',
    '店家随后退还了12元差价，没有其他费用。',
    '扣除退款，这次订餐每人实际付了多少元？',
    '35元',
    '(117 − 12) ÷ 3 = 35',
  ],
]) {
  test(q, (t) => check(t, q, [a, b], answer, formula));
}

for (const [reason, example, i, before, after] of [
  ['a different event', advance, 0, '手工课', '亲子手工课'],
  ['a different day', advance, 0, '手工课', '上周手工课'],
  ['a different charge', advance, 1, '材料费', '报名费'],
  ['a different payer', advance, 1, '让我', '让小李'],
  ['a request without payment confirmation', advance, 2, '需要垫付', '实际垫付了'],
  ['a future payment', advance, 1, '收款时', '准备收款时'],
  ['a per-family rate', advance, 0, '每人', '每家'],
  ['separate discounts', advance, 1, '整单', '每人'],
  ['an ambiguous count', advance, 0, '九个', '八九个'],
  ['an estimated amount', advance, 1, '十二元', '约十二元'],
  ['a discount larger than the order', advance, 1, '十二元', '两百元'],
  ['a currency mismatch', advance, 0, '十八元', '十八美元'],
  ['a different purchase', refund, 0, '买菜', '买水果'],
  ['a different party', refund, 0, '我们', '他们'],
  ['a different split unit', refund, 2, '每家', '每人'],
  ['a different refund source', refund, 1, '商家', '邻居'],
  ['a private refund', refund, 1, '退回了', '单独退给我'],
  ['a refund still pending', refund, 1, '退回了', '答应退回'],
  ['a missing agreement', refund, 0, '，说好最后各家平摊', ''],
  ['remaining charges', refund, 1, '没有别的费用', '还有运费'],
  ['an unspecified remainder', refund, 1, '四十元', '四十一元'],
  ['a competing order', refund, 1, '后来', '后来给另一单'],
]) {
  test('decline net cost with ' + reason, (t) => {
    const parts = example.slice(0, 3);
    parts[i] = parts[i].replace(before, after);
    return check(t, parts[2], parts.slice(0, 2));
  });
}

test('an extra debit without the event name prevents a final share', (t) =>
  check(t, refund[2], [refund[0], refund[1], '后来还收了一笔包装费。']));

test('a refund lacking an order name cannot choose between two group payments', (t) =>
  check(t, refund[2], [refund[0].replace('买菜', '买水果'), refund[0], refund[1]]));

test('an earlier purchase remains a rival even with a different payment verb', (t) =>
  check(t, refund[2], ['我们买水果还花了两百块。', refund[0], refund[1]]));

test('a second outing with the same fee prevents attributing a discount', (t) =>
  check(t, advance[2], [advance[0].replace('手工课', '绘画课'), advance[0], advance[1]]));
