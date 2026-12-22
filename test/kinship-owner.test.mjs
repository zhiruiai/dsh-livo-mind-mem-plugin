import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { verifyLinkedAnswer } from '../lib/retrieval/linked-recall.js';
import { aliasAssignment } from '../lib/language/alias-assignments.js';

const q = '我们家这次是谁负责订照相馆？';
const names = '瑶瑶是我的姐姐，小石是我的弟弟。';
const jobs = '我们约好过年一起拍全家福，我弟弟主动把订照相馆的事揽了下来。';
const lookup = (text, ...lines) =>
  aliasAssignment(
    text,
    lines.map((value, i) => ({ at: i + 1, value })),
  )?.answer;

test('family duties join a single exact role to its name in either sentence order', () => {
  for (const [who, roster, task, expected] of [
    [q, names, jobs, '小石'],
    [q, names, jobs.replace('弟弟', '姐姐'), '瑶瑶'],
    [q, names.replace('弟弟', '哥哥').replace('姐姐', '弟弟'), jobs, '瑶瑶'],
    [
      '家里这回订车票由谁负责？',
      '我姐姐叫文文，弟弟叫阿朗。',
      '我姐姐负责买水果，我弟弟负责订车票。',
      '阿朗',
    ],
    ['这次谁负责接客人？', '我的爸爸叫林生。', '接客人由我爸爸负责。', '林生'],
    ['我家谁负责做饭？', '我表姐名叫叶青。', '我表姐负责做饭。', '叶青'],
  ]) {
    assert.equal(lookup(who, roster, task), expected);
    assert.equal(lookup(who, task, roster), expected);
  }
});

test('do not infer an owner from joint work, an ambiguous directory, or another family', () => {
  for (const lines of [
    [names],
    [jobs],
    [names.replace('姐姐', '弟弟'), jobs],
    [names.replace('瑶瑶', '小石'), jobs],
    [names.replace('小石', '别人'), jobs],
    [names.replace('我的弟弟', '他的弟弟'), jobs],
    [names, jobs.replace('我弟弟', '她弟弟')],
    [names, jobs.replace('我弟弟', '我堂弟')],
    [names, jobs.replace('我弟弟', '我姐姐和我弟弟')],
    [names, jobs.replace('主动', '可能')],
    [names, jobs.replace('订照相馆', '订酒店')],
    [names, '我弟弟协助订照相馆。'],
    [names, '我弟弟负责订照相馆，我姐姐负责订照相馆。'],
    [names, '我弟弟负责订照相馆，我姐姐负责订照相馆和买车票。'],
    ['我弟弟是摄影师。', jobs],
    ['我弟弟叫小石吗。', jobs],
    [names, '我弟弟负责订照相馆，我姐姐负责把钱给我弟弟。'],
    [names, '我姐姐帮我弟弟负责订照相馆。'],
    [names, '我弟弟上次负责订照相馆。'],
    [names, '上次我弟弟负责订照相馆。'],
    [names, '我弟弟负责订照相馆，后来作废。'],
    [names, jobs, '我还有一个弟弟叫小云。'],
    [names, jobs, '刚才的分工撤回。'],
  ])
    assert.equal(lookup(q, ...lines), undefined, lines.join('/'));
});

test('a live two-source family assignment expires on withdrawal', async (t) => {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const scope = { role: 'assistant', subject: 'u', speaker: 'u', audience: ['u'] };
  const write = (text, at) =>
    engine.write({ ...scope, text, at, id: String(at), captureEpisodes: 'conversation' });
  write(names, 1);
  write(jobs, 2);
  const read = { ...scope, text: q, at: 3 };
  const { result } = await selectMemory({ engine, read, mind: true, reasoner: false });
  const verify = (at) => verifyLinkedAnswer(engine, { ...read, at }, result.evidence, 'q');
  assert.equal(result.reason, 'linked_recall');
  assert.equal(verify(3), '小石');
  write('刚才那个分工已经取消。', 4);
  assert.equal(verify(5), null);
});
