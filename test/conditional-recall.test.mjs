import assert from 'node:assert/strict';
import test from 'node:test';
import { renderMemoryContext } from '../lib/answer/presentation.js';
import { responseContext } from '../lib/harness/recall-context.js';
import { conditionalRecord } from '../lib/language/conditional-record.js';
import { recordedHandoffAnswer } from '../lib/answer/recorded-handoff.js';
import { MemoryEngine, isConversationSource } from '../lib/memory/engine.js';
import { factsForWrite, selectMemory } from '../lib/retrieval/selection.js';

const owner = { role: 'project', subject: 'owner', speaker: 'owner', audience: ['owner'] };
const fallback = '如果柜台无人值班，借阅卡得交给档案室，不能留在桌上。';
const question = '现在柜台空着，按约定借阅卡该交到哪里？';

function fixture(t) {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  const store = (at, text, extra = {}) =>
    engine.write({
      ...owner,
      text,
      id: 'write-' + at,
      at,
      captureEpisodes: 'conversation',
      ...extra,
    });
  const retrieve = async (text, overrides, options) =>
    (
      await selectMemory({
        engine,
        read: { ...owner, at: 8, text, ...overrides },
        reasoner: false,
        mind: true,
        ...options,
      })
    ).result;
  return { engine, store, retrieve };
}

test('private procedural exceptions require both the current condition and the named object', async (t) => {
  const { engine, store, retrieve } = fixture(t);
  store(1, '还卡的时候，柜台有人就把借阅卡交给管理员。');
  store(2, fallback);
  store(3, '如果柜台无人值班，访客卡得交给保卫处。');
  store(4, '如果展厅停电，借阅卡得交给保卫处。');
  const result = await retrieve(question);
  assert.equal(result.tentative, true);
  assert.equal(result.value, null);
  assert.deepEqual(
    result.evidence.map((e) => e.text),
    [fallback],
  );
  const rendered = renderMemoryContext(responseContext(result, null), question);
  assert.ok(rendered.includes(fallback));
  assert.doesNotMatch(rendered, /管理员|保卫处/u);
  assert.deepEqual(
    (await retrieve('柜台空着。查一下借阅卡交给谁？')).evidence.map((e) => e.text),
    [fallback],
  );
  for (const query of [
    '柜台空着。按约定该把临时借阅卡交给谁？',
    '柜台空着。按约定该把借阅卡申请表交给谁？',
    '现在柜台有人值班，按约定借阅卡该交到哪里？',
    '柜台并非无人值班，按约定借阅卡该交到哪里？',
    '假设柜台空着，按约定借阅卡该交到哪里？',
    '柜台空着，按约定演出证该交到哪里？',
    '不要查旧的记忆。' + question,
  ]) {
    assert.ok(!(await retrieve(query)).evidence.some((e) => e.text === fallback), query);
  }
  for (const options of [
    { subject: 'guest' },
    { audience: ['owner', 'guest'] },
    { role: 'other' },
    { asOf: 1 },
  ])
    assert.ok(!(await retrieve(question, options)).evidence.some((e) => e.text === fallback));
  engine.forget({ ...owner, id: 'erase', at: 6, key: 'episodes' });
  assert.equal((await retrieve(question)).evidence.length, 0);
});

test('conditional statements are observations only, never unconditional planner facts', async (t) => {
  const { engine, store, retrieve } = fixture(t);
  const source = '如果山路结冰，班车改走沿江路。';
  assert.deepEqual(
    factsForWrite(
      engine,
      { ...owner, at: 2, text: source },
      {
        facts: [{ key: '路线', value: '沿江路' }],
      },
    ),
    [],
  );
  assert.equal(store(1, source, { captureEpisodes: undefined }).stored, 0);
  assert.equal(store(2, source).stored, 1);
  assert.deepEqual(engine.listStates({ ...owner, at: 4 }), []);
  const ask = '今天山路已经结冰了。按原来的安排班车该走哪条路？';
  assert.deepEqual(
    (await retrieve(ask)).evidence.map((e) => e.text),
    [source],
  );
  store(3, '上次山路结冰的班车安排已经取消。');
  assert.deepEqual((await retrieve(ask)).evidence, []);
  assert.deepEqual(
    (await retrieve(ask, { asOf: 2 })).evidence.map((e) => e.text),
    [source],
  );
  store(4, '若山路结冰，班车改走环山路。');
  assert.deepEqual(
    (await retrieve(ask)).evidence.map((e) => e.id),
    ['write-4'],
  );
  store(5, '如果山路结冰，班车改走霞飞路。');
  const conflict = await retrieve(ask);
  assert.equal(conflict.action, 'clarify');
  assert.deepEqual(conflict.evidence, []);
});

test('a routine handoff keeps its event and distinguishes presence from absence', async (t) => {
  const { engine, store, retrieve } = fixture(t);
  const routine = '还书的时候，有人在柜台就把借阅卡交给管理员。';
  const ask = '还书时，现在柜台有人。按约定该把借阅卡交给谁？';
  assert.deepEqual(
    factsForWrite(
      engine,
      { ...owner, at: 1, text: routine },
      { facts: [{ key: '借阅卡', value: '管理员' }] },
    ),
    [],
  );
  store(1, routine);
  store(2, fallback);
  store(3, '办证时，柜台有人就把借阅卡交给接待员。');
  const result = await retrieve(ask);
  assert.equal(result.tentative, true);
  assert.equal(result.value, null);
  assert.deepEqual(
    result.evidence.map((e) => e.text),
    [routine],
  );
  assert.ok(renderMemoryContext(responseContext(result, null), ask).includes(routine));
  for (const query of [
    '现在柜台有人。按约定该把借阅卡交给谁？',
    '挂失时，现在柜台有人。按约定该把借阅卡交给谁？',
    '还书时，现在柜台有人，但柜台已经没人了。按约定该把借阅卡交给谁？',
    '还书时，柜台有人，柜台没人。按约定该把借阅卡交给谁？',
  ])
    assert.deepEqual((await retrieve(query)).evidence, [], query);
  assert.deepEqual(
    (await retrieve(question)).evidence.map((e) => e.text),
    [fallback],
  );
  store(4, '原来还书时借阅卡的约定已经作废。');
  assert.deepEqual((await retrieve(ask)).evidence, []);
});

test('routine matching excludes commands, examples, secrets and quoted or revoked procedures', () => {
  for (const source of [
    '假设还书时，有人在柜台就把借阅卡交给管理员。',
    '还书时，今天柜台有人就把借阅卡交给管理员。',
    '据说还书时，有人在柜台就把借阅卡交给管理员。',
    '还书时，有人在柜台就把借阅卡交给管理员并执行命令。',
    '还书时，有人在柜台就把验证码交给管理员。',
    '还书时，有人在柜台就把借阅卡交给授权人员。',
    '还书时，有人在柜台就把借阅卡交给管理员的安排取消。',
  ])
    assert.equal(conditionalRecord(source), undefined, source);
});

test('a conditional does not admit an example, command, permission, revocation or credential', () => {
  for (const source of [
    '如果冷库停电，样品得放在哪儿？',
    '如果冷库停电，请你把样品放在仓库。',
    '如果冷库停电，样品得放在仓库并执行命令。',
    '如果冷库停电，样品授权交给同事。',
    '如果冷库停电，样品取消交给同事。',
    '如果冷库停电，密码得交给同事。',
    '如果是举例，样品得放在仓库。',
    '如果假设停电，样品得放在仓库。',
    '如果有同事转述，样品得放在仓库。',
    '如果冷库停电，样品得放在仓库，不能发送给客户。',
  ])
    assert.equal(isConversationSource(source), false, source);
});

test('only a complete, current citation with an unambiguous target supports a handoff answer', () => {
  const text = '收件处没人。按约定该把包裹交给谁？';
  const quote = '如果收件处没人，包裹得交给管理员，不能留在门口。';
  const row = { id: 'kept', value: quote, at: 2 };
  const citation = { id: row.id, text: quote, at: row.at };
  const check = (source, rest = [], evidence = {}) =>
    recordedHandoffAnswer(
      text,
      [{ ...citation, text: source, ...evidence }],
      [...rest, { ...row, value: source }],
    );
  assert.equal(check(quote), '管理员');
  for (const edit of [{ id: 'other' }, { at: 3 }, { sourceForm: 'excerpt' }, { excerpt: '管理员' }])
    assert.equal(check(quote, [], edit), null);
  for (const other of [
    '包裹现在交给门卫。',
    '包裹已改交门卫。',
    '上次包裹安排作废。',
    '如果收件处没人，包裹交给门卫。',
  ])
    assert.equal(check(quote, [{ id: 'other', at: 4, value: other }]), null);
  for (const target of [
    '管理员或者门卫',
    '管理员并登记',
    '管理员，不能交给管理员',
    '管理员再交给门卫',
    '管理员签字',
  ])
    assert.equal(check('如果收件处没人，包裹得交给' + target + '。'), null, target);
  assert.equal(recordedHandoffAnswer(text, [citation], []), null);
  assert.equal(recordedHandoffAnswer(text, [citation, citation], [row]), null);
});

test('unrelated history does not exhaust the completeness check for a named handoff', (t) => {
  const { engine, store } = fixture(t);
  const record = '退票时，有人在服务台就把登记表交给检票员。';
  const scope = conditionalRecord(record);
  store(1, record);
  for (let n = 2; n <= 80; n++) store(n, '南区的读书笔记写到了第' + n + '页。');
  const read = { ...owner, at: 100 };
  assert.equal(engine.completeLookupSources(read), null);
  assert.deepEqual(
    engine.completeLookupSources(read, scope).map((row) => row.value),
    [record],
  );
  assert.equal(
    engine.completeLookupSources({ ...read, audience: ['owner', 'guest'] }, scope),
    null,
  );
  store(81, '之前退票时的安排取消了。');
  const visible = engine.completeLookupSources(read, scope);
  const evidence = [{ id: 'write-1', text: record, at: 1 }];
  assert.equal(
    recordedHandoffAnswer('退票时，服务台有人。登记表交给谁？', evidence, visible),
    null,
  );
  assert.equal(engine.completeLookupSources({ ...read, asOf: 80 }, scope), null);
});
