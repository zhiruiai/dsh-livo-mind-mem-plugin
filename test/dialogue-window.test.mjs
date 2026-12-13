import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { dialogueWindow } from '../lib/retrieval/dialogue-window.js';
import { chineseDialogueRecall } from '../lib/language/dialogue.js';
import { mismatchedDialogueSubject } from '../lib/language/dialogue-subject.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { dialoguePerspective } from '../lib/retrieval/dialogue-perspective.js';

test('role aliases refer only to an actual labelled participant and preserve a specified action', () => {
  const source = ['凭取件单在北门登记。', '我知道了，谢谢。'];
  assert.equal(dialoguePerspective('那位女士需要在哪里登记？', ['男','女'], source)?.subject, '女');
  assert.equal(dialoguePerspective('那位女士需要在哪里登记？', ['宁慧','许桐'], source), undefined);
  assert.equal(dialoguePerspective('梁女士需要在哪里登记？', ['男','女'], source), undefined);
  assert.equal(dialoguePerspective('那位女士需要在哪里换票？', ['男','女'], source), undefined);
});

test('an inferred participant question retrieves the exchange backing the inference', async (t) => {
  // Equal vectors cannot distinguish speakers, chronological order or topics.
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const data = JSON.parse(body).input.map((_, index) => ({ index, embedding: [1, 0] }));
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); return new Promise(done => server.close(done)); });
  const semantic = { url: 'http://127.0.0.1:' + server.address().port, model: 'fixture' };
  const scope = { role: 'personal', subject: 'reader', speaker: 'reader', audience: ['reader'] };
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  const write = (i,text, patch = {}) => db.write({ ...scope, ...patch, at:i, id:'t'+i, text, facts:[], captureEpisodes:'conversation' });
  const lookup = async (text, patch = {}) => {
    const read = { ...scope, at:100, text, ...patch };
    const { result } = await selectMemory({ engine:db, read, semantic, mind:true, reasoner:false });
    return result.evidence.map(r=>r.id);
  };
  write(1,'阿朗：我的小提琴昨晚排练时断了一根弦。');
  write(2,'小晴：您把琴交给我，修好我给您留张取件单。');
  assert.deepEqual(await lookup('二人之间可能是什么关系？'), ['t1','t2']);
  assert.deepEqual(await lookup('无关的乔梅与卓安是什么关系？'), []);
  assert.deepEqual(await lookup('乔梅刚刚在做什么？'), []);
  assert.deepEqual(await lookup('乔梅在找什么？'), []);
  assert.deepEqual(await lookup('锦溪图书馆通常几点闭馆？'), []);
  assert.deepEqual(await lookup('二人可能是什么关系？', {audience:['reader','visitor']}), []);
  write(3,'小晴：我撤回刚才的答复。');
  assert.deepEqual(await lookup('二人之间可能是什么关系？'), []);
  const art = { subject:'art', speaker:'art', audience:['art'] };
  write(1,'风铃：我们把壁灯装在书架旁边吧？', art);
  write(2,'月琴：我觉得装在走廊也不错，你觉得呢？', art);
  write(3,'风铃：那还是装在楼梯口吧。', art);
  write(4,'月琴：嗯，我看也行。', art);
  assert.deepEqual(await lookup('两人最终把壁灯装在哪儿？',art), ['t3','t4']);
  const aside = { subject:'aside', speaker:'aside', audience:['aside'] };
  write(1,'风铃：我们把壁灯装在书架旁边吧？', aside);
  write(2,'月琴：先放一下吧，我们聊聊风扇。', aside);
  write(3,'风铃：我觉得把风扇装在工作间吧。', aside);
  write(4,'月琴：嗯，我看也行。', aside);
  assert.ok(!(await lookup('两人最终把壁灯装在哪儿？',aside)).includes('t4'));

  const plans = { subject: 'plans', speaker: 'plans', audience: ['plans'] };
  write(1, '麦禾：展厅的支架还没固定。', plans);
  write(2, '苏岚：我打算先把支架固定，再挂灯。', plans);
  assert.deepEqual(await lookup('苏岚接下来准备做什么？', plans), ['t2']);
  for (const question of ['麦禾准备做什么？', '秦安打算做什么？', '这两个人的同事计划做什么？'])
    assert.deepEqual(await lookup(question, plans), [], question);
  write(3, '苏岚：我打算先固定它，不过刚刚又改主意了。', plans);
  assert.deepEqual(await lookup('苏岚计划做什么？', plans), []);

  const aliases = {subject:'address',speaker:'address',audience:['address']};
  write(1,'男：小念，你还在整理图纸吗？',aliases);
  write(2,'女：我刚交完班了，打算先归还展架。',aliases);
  assert.deepEqual(await lookup('小念接下来打算做什么？',aliases),['t1','t2']);
  assert.deepEqual(await lookup('小岑接下来打算做什么？',aliases),[]);

  const office = { subject: 'office', speaker: 'office', audience: ['office'] };
  write(1, '女：请问这个柜子能寄存整箱样品吗？', office);
  write(2, '男：可以，但得在午休前取回。', office);
  assert.ok((await lookup('男的主要是什么意思？', office)).includes('t2'));
  assert.deepEqual(await lookup('方辰主要是什么意思？', office), []);

  const clock = { subject: 'clock', speaker:'clock', audience:['clock'] };
  write(1,'燕禾：我们几点交班？',clock);
  write(2,'春屿：现在三点，再过半个小时后吧。',clock);
  assert.deepEqual(await lookup('他们要几点交班？',clock),['t1','t2']);

  const interpretation = {subject:'interpret',speaker:'interpret',audience:['interpret']};
  write(1,'林屿：你以前见过这种锔瓷工艺吗？',interpretation);
  write(2,'胡曼：你连瓷钉都没看到？',interpretation);
  assert.deepEqual(await lookup('胡曼想表达什么意思？',interpretation),['t1','t2']);
  assert.deepEqual(await lookup('祁鸣想表达什么意思？',interpretation),[]);
  assert.deepEqual(await lookup('胡曼想表达什么意思？',{...interpretation,audience:['interpret','visitor']}),[]);
  write(3,'胡曼：我撤回刚才那句话。',interpretation);
  assert.deepEqual(await lookup('胡曼想表达什么意思？',interpretation),[]);

  // A request about the whole exchange should survive a polite closing.
  // Vary where the informative exchange sits; chronology alone cannot find it.
  const project = [
    '白榆：我们要把温室的传感器移到天窗旁边，湿度记录才不会受水雾影响。',
    '杜衡：那我今天把传感器移过去，再核对湿度记录。',
  ];
  const greeting = ['白榆：你现在方便吗？', '杜衡：方便，你说吧。'];
  const closing = ['白榆：那就先这样吧。', '杜衡：好，回头再聊。'];
  for (const [index, lines] of [
    [...project, ...greeting, ...closing],
    [...greeting, ...project, ...closing],
  ].entries()) {
    const subject = 'overview-' + index;
    const who = { subject, speaker: subject, audience: [subject] };
    lines.forEach((line, i) => write(i + 1, line, who));
    const start = lines.indexOf(project[0]) + 1;
    assert.deepEqual(await lookup('从刚才的对话中，我们可以知道什么？', who), [
      't' + start, 't' + (start + 1),
    ]);
    assert.deepEqual(await lookup('从刚才的对话中，我们可以知道什么？', {
      ...who, audience: [subject, 'visitor'],
    }), []);
  }

});

test('time and location replies must describe the same subject', () => {
  assert.equal(
    mismatchedDialogueSubject('青釉样品收在哪个柜子？', '木刻样品放在西侧的柜子。'),
    true,
  );
  assert.equal(
    mismatchedDialogueSubject('青釉样品收在哪个柜子？', '青釉样品放在西侧的柜子。'),
    false,
  );
  assert.equal(mismatchedDialogueSubject('菜市场几点收市？', '我下午四点参加校运会。'), true);
  assert.equal(mismatchedDialogueSubject('菜市场几点收市？', '下午四点。'), false);
  assert.equal(mismatchedDialogueSubject('几点交班？', '现在三点，二十分钟以后吧。'), false);
  assert.equal(mismatchedDialogueSubject('几点交班？', '现在三点，二十分钟以后开家长会。'), true);
});

test('recent inferred speech uses the latest exchange while a specified subject stays anchored', async (t) => {
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const { input } = JSON.parse(raw);
    const data = input.map((s, index) => ({
      index,
      embedding: /蜡封|档案室/u.test(s) ? [1, 0] : [0, 1],
    }));
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    return new Promise((done) => server.close(done));
  });
  const semantic = { url: 'http://127.0.0.1:' + server.address().port, model: 'fixture' };
  const scope = { role: 'archivist', subject: 'reader', speaker: 'reader', audience: ['reader'] };
  const db = new MemoryEngine(':memory:');
  t.after(() => db.close());
  for (const [i, text] of [
    '阿桐：你还需要修补文书的蜡封吗？',
    '苏岩：蜡封昨天已经补好了。',
    '阿桐：复印机没有纸了，你那儿有多的吗？',
    '苏岩：我去储藏室看看。',
  ].entries())
    db.write({
      ...scope,
      id: 'line-' + i,
      at: i + 2,
      text,
      facts: [],
      captureEpisodes: 'conversation',
    });
  const ids = async (text, base = {}) => {
    const query = { ...scope, at: 100, text, ...base };
    return (
      await dialogueWindow({ query, observations: db.listObservations(query), semantic })
    ).map((x) => x.id);
  };
  assert.deepEqual(await ids('苏岩是什么意思？'), ['line-2', 'line-3']);
  assert.deepEqual(await ids('阿桐谈到蜡封时，苏岩怎么回答的？'), ['line-0', 'line-1']);
  // The misleading vector is deliberately identical to the earlier topic.
  assert.deepEqual(await ids('苏岩提到的档案室几点关门？'), []);
  assert.deepEqual(await ids('苏岩是什么意思？', { at: 24 * 3_600_000 }), []);
  assert.deepEqual(await ids('苏岩是什么意思？', { audience: ['reader', 'visitor'] }), []);
  db.write({
    ...scope,
    id: 'revoke',
    at: 7,
    text: '苏岩：我撤回刚才的答复。',
    facts: [],
    captureEpisodes: 'conversation',
  });
  assert.deepEqual(await ids('苏岩是什么意思？'), []);
  const other = new MemoryEngine(':memory:');
  t.after(() => other.close());
  for (const [i, line] of ['苏岩：展馆几点闭馆？', '乔安：花鸟市场下午四点闭馆。'].entries())
    other.write({
      ...scope,
      id: 'clock-' + i,
      at: i + 1,
      text: line,
      facts: [],
      captureEpisodes: 'conversation',
    });
  const read = { ...scope, text: '展馆几点闭馆？', at: 30 },
    obs = other.listObservations(read);
  assert.deepEqual(chineseDialogueRecall(read.text, obs), []);
  assert.deepEqual(await dialogueWindow({ query: read, observations: obs, semantic }), []);
});
