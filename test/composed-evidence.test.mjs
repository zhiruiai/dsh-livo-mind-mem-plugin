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

async function ask(t, text, lines) {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const put = (value, at) =>
    engine.write({ ...scope, text: value, at, id: String(at), captureEpisodes: 'conversation' });
  for (const [i, line] of lines.entries()) put(line, i + 1);
  const read = { ...scope, text, at: 20 };
  const { result } = await selectMemory({ engine, read, mind: true, reasoner: false });
  return {
    result,
    put,
    verify: (extra) =>
      verifyLinkedAnswer(engine, { ...read, ...extra }, result.evidence ?? [], 'question'),
  };
}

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
