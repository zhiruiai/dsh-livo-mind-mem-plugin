import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';
import { privatePolicy } from '../lib/memory/private-fields.js';
import { privateOperation } from '../lib/harness/private-input.js';
import { memoryStartup, privateInputs } from '../lib/harness/command-scope.js';
import { apply } from '../lib/harness/plugin.js';

test('private routing is local, bilingual, conservative and label-aware', () => {
  const policy = privatePolicy(['客户暗号']);
  const route = (text) => privateOperation(text, policy);
  for (const text of [
    '我的标记色是青瓷绿。',
    '我喜欢 TypeScript。',
    '项目截止日是2026-08-10。',
    'get test',
  ])
    assert.equal(route(text), undefined);
  for (const [input, key, value] of [
    ['我的手机号码是13800001122。', '手机号', '13800001122'],
    ['请记住，我的邮箱是user@example.test。', '邮箱', 'user@example.test'],
    ['My home address is Sample Street.', '家庭住址', 'Sample Street'],
    ['我的客户暗号是琥珀绣球。', '客户暗号', '琥珀绣球'],
    ['vault set 项目 = 示例', '项目', '示例'],
  ]) {
    assert(policy.sensitive(input));
    assert.deepEqual(route(input), { kind: 'write', key, value });
  }
  assert.deepEqual(route('What is my phone number?'), { kind: 'get', key: '手机号' });
  assert.deepEqual(route('我的客户暗号是什么？'), { kind: 'get', key: '客户暗号' });
  assert.deepEqual(route('forget 电话'), { kind: 'forget', key: '手机号' });
  for (const text of [
    '我的手机号是假的。',
    '请告诉我邮箱',
    '我的地址可能是示例路。',
    '我的客户暗号是甲，项目是乙。',
    '我的密码是合成样本',
    '我的密\u200b码是合成样本',
    'API_KEY=somebody',
    'set 邮箱 = password@example.test',
    '我的标记色是青色。\n我的邮箱是user@example.test',
    '明文 １３８００００１１２２',
    '裸值 nobody@example.test',
    'vault set 临时 = sk-' + '1234567890'.repeat(3),
  ]) {
    assert(policy.sensitive(text));
    assert.equal(route(text), null);
  }
});

test('dual mode rejects misconfiguration before opening any store', () => {
  const config = { dbPath: 'a', vaultPath: 'b', encryption: { mode: 'pq' } };
  for (const invalid of [
    { vaultPath: 'a' },
    { vaultPath: ' ' },
    { vaultPath: null },
    { encryption: undefined },
    { encryption: { mode: 'off' } },
    { encryption: { mode: 'vault' } },
    { idleLockSeconds: 0 },
    { privateFields: [''] },
    { privateFields: 'a' },
    { vaultPath: undefined, privateFields: ['邮箱'] },
  ])
    assert.throws(
      () => apply({ get: () => undefined }, { ...config, ...invalid }),
      /stores|vaultPath|idleLockSeconds|privateFields/,
    );
});

function dualHost(t, unlock = true) {
  const events = {},
    cleanup = [];
  const ctx = {
    get: (name) => (name === 'agents' ? { list: () => [] } : undefined),
    effect: (fn) => cleanup.push(fn()),
    on: (name, fn) => (events[name] = fn),
    inject: (_, fn) => fn({ commands: { register: (def) => (events.command = def.handler) } }),
  };
  const old = process.env.MINDMEM_UNLOCK_FD;
  if (unlock) process.env.MINDMEM_UNLOCK_FD = '3';
  else delete process.env.MINDMEM_UNLOCK_FD;
  t.after(() => {
    if (old === undefined) delete process.env.MINDMEM_UNLOCK_FD;
    else process.env.MINDMEM_UNLOCK_FD = old;
    cleanup.reverse().forEach((f) => f());
  });
  const config = {
    dbPath: 'primary',
    vaultPath: 'safe',
    encryption: { mode: 'pq' },
    privateFields: ['暗号'],
    idleLockSeconds: 1,
  };
  return { ctx, events, start: () => apply(ctx, config), dispose: () => cleanup.splice(0).reverse().forEach(f => f()) };
}

test('retired unlock cannot replace a later activation or leak either connection', async (t) => {
  const first = dualHost(t), next = dualHost(t);
  const root = {};
  first.ctx.root = next.ctx.root = root;
  const wait = Promise.withResolvers();
  const stores = Array.from({ length: 4 }, () => {
    const store = new MemoryEngine(':memory:');
    t.mock.method(store, 'close');
    return store;
  });
  let n = 0;
  t.mock.method(MemoryEngine, 'open', async () => {
    const i = n++;
    if (i < 2) await wait.promise;
    return stores[i];
  });
  const old = first.start();
  first.dispose();
  await next.start();
  const active = privateInputs.get(root);
  assert.equal(typeof active, 'function');
  wait.resolve();
  await assert.rejects(old, /disposed/);
  assert.equal(first.events.command, undefined);
  assert.equal(privateInputs.get(root), active);
  assert.deepEqual(stores.map(s => s.close.mock.callCount()), [1, 1, 0, 0]);
  next.dispose();
  assert(!privateInputs.has(root));
  assert.deepEqual(stores.map(s => s.close.mock.callCount()), [1, 1, 1, 1]);
  assert.equal(next.events.command({ rawInput: 'get a', signal: new AbortController().signal }).kind, 'error');
});

test('a Cordis fiber invalidated before effect cleanup never publishes the pair', async (t) => {
  const { ctx, start, events } = dualHost(t);
  ctx.fiber = { uid: 1 };
  const close = t.mock.fn();
  t.mock.method(MemoryEngine, 'open', async () => ({ close }));
  const job = start();
  ctx.fiber.uid = null;
  await assert.rejects(job, /disposed/);
  assert.equal(close.mock.callCount(), 2);
  assert(!memoryStartup.has(ctx) && !privateInputs.has(ctx) && !events.command);
});

for (const failed of ['primary', 'safe']) {
  test('dual startup waits for and closes its peer when ' + failed + ' fails', async (t) => {
    const { ctx, events, start } = dualHost(t);
    const peer = Promise.withResolvers();
    const close = t.mock.fn();
    const open = t.mock.method(MemoryEngine, 'open', async (path) => {
      if (path === failed) throw Error('open failed');
      return peer.promise;
    });
    const rejected = assert.rejects(start(), /open failed/);
    assert.deepEqual(
      open.mock.calls.map((c) => c.arguments[0]),
      ['safe', 'primary'],
    );
    await new Promise(setImmediate);
    assert(memoryStartup.has(ctx));
    assert.equal(events.command, undefined);
    peer.resolve({ close });
    await rejected;
    assert.equal(close.mock.callCount(), 1);
    assert.equal(memoryStartup.has(ctx), false);
    assert.equal(events.command, undefined);
  });
}

test('dual startup without an unlock pipe opens only the primary', async (t) => {
  const { events, start } = dualHost(t, false);
  const open = t.mock.method(MemoryEngine, 'open', async () => new MemoryEngine(':memory:'));
  await start();
  assert.deepEqual(
    open.mock.calls.map((c) => c.arguments[0]),
    ['primary'],
  );
  assert.equal(typeof events.command, 'function');
});

test('ordinary commands never touch or extend an unlocked vault, including after timeout', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const primary = new MemoryEngine(':memory:');
  const vault = new MemoryEngine(':memory:');
  const reads = t.mock.method(vault, 'recall'),
    writes = t.mock.method(vault, 'write');
  const lock = t.mock.method(vault, 'close');
  t.mock.method(MemoryEngine, 'open', async (p) => (p === 'primary' ? primary : vault));
  const { events, start } = dualHost(t);
  await start();
  const agent = { session: { id: 'fixture', header: { cwd: '.' } } };
  let id = 0;
  const command = (rawInput) =>
    events.command({
      agent,
      rawInput,
      commandId: 'id' + ++id,
      signal: new AbortController().signal,
    });
  assert.equal(command('我的暗号是银杏。').text, 'Saved.');
  assert.equal(writes.mock.callCount(), 1);
  t.mock.timers.tick(800);
  assert.equal(command('set 暖色 = 琥珀').text, 'Saved.');
  assert.match(command('get 暖色').text, /found/);
  assert.notEqual(writes.mock.calls[0].arguments[0].role, undefined);
  assert.equal(reads.mock.callCount(), 0);
  t.mock.timers.tick(201);
  assert.equal(lock.mock.callCount(), 1);
  assert.equal(command('我的暗号是月桂。').kind, 'error');
  assert.equal(command('get 暗号').kind, 'error');
  assert.match(command('get 暖色').text, /found/);
  assert.equal(writes.mock.callCount(), 1);
  assert.equal(reads.mock.callCount(), 0);
  const messages = [
    {
      role: 'user',
      source: { kind: 'user' },
      id: 'replay',
      content: [{ type: 'text', text: '我的暗号是银杏。' }],
    },
  ];
  const denied = await events['agent/pre-step']({ agent, messages }, () =>
    assert.fail('private text reached downstream'),
  );
  assert.equal(denied.kind, 'reject');
});
