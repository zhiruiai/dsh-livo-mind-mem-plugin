import assert from 'node:assert/strict';
import test from 'node:test';
import { CommandRuntime } from '@deepseek-ai/dsh-commands';
import { MemoryEngine } from '../lib/memory/engine.js';
import { apply } from '../lib/harness/plugin.js';
import { apply as route } from '../lib/harness/headless-router.js';

// Keep the host's actual parse, invocation, normalization and lifecycle events.
async function setup(t, config = {}) {
  const events = [];
  const agent = {
    session: {
      id: 'mine',
      header: { cwd: '.' },
      append: (type, data) => events.push({ type, data }),
    },
  };
  const engine = new MemoryEngine(':memory:');
  const close = t.mock.method(engine, 'close');
  t.mock.method(MemoryEngine, 'open', async () => engine);
  let definition,
    dispose,
    exit,
    seq = 0;
  const commands = Object.assign(Object.create(CommandRuntime.prototype), {
    register: (command) => {
      definition = command;
    },
    view: () => new Map([['mindmem', { definition }]]),
    mintCommandId: () => 'cmd-' + ++seq,
  });
  const services = {
    agents: { create: async () => ({ agent }) },
    sessions: { flush() {} },
    commands,
    appExit: (code) => exit.resolve(code),
  };
  const ctx = {
    [Symbol.for('cordis.root')]: {},
    get root() {
      throw Error('cannot get property root without inject');
    },
    get: (name) => services[name],
    effect: (setup) => {
      dispose = setup();
    },
    inject: (_, register) => register(services),
    on: () => assert.fail('unexpected model hook'),
  };
  await apply(ctx, {
    dbPath: ':memory:',
    encryption: { mode: 'vault' },
    userId: 'fixture',
    workflows: true,
    ...config,
  });
  t.after(dispose);
  const remote = async (line) =>
    (await commands.execute(agent, '/mindmem ' + line, [], new AbortController().signal)).result;
  const local = async (line, json = false) => {
    exit = Promise.withResolvers();
    const out = t.mock.method(process.stdout, 'write', () => true);
    try {
      route(ctx, { task: '/mindmem ' + line, json });
      const code = await exit.promise;
      const text = out.mock.calls[0].arguments[0].trim();
      return { code, text: json ? JSON.parse(text).text : text };
    } finally {
      out.mock.restore();
    }
  };
  return { remote, local, events, close, dispose, engine };
}

test('private command results reach stdout only, including keys, workflows and errors', async (t) => {
  const { remote, local, events, engine } = await setup(t);
  assert.equal((await local('set amber = violet')).text, 'Saved: amber');
  assert.equal((await local('get amber', true)).text, 'violet');
  assert.match((await remote('get amber')).text, /found.*local headless/);
  assert.equal((await remote('flow set amber = violet > finish')).kind, 'error');
  assert.doesNotMatch((await local('flow list')).text, /amber/);
  assert.equal((await local('flow set amber = violet > finish')).code, 0);
  assert.match((await local('flow show amber')).text, /violet/);
  assert.equal((await remote('forget amber')).text, 'Erased.');
  assert.equal((await remote('get amber')).text, 'No memory found.');
  t.mock.method(engine, 'recall', () => {
    throw Error('violet');
  });
  assert.equal((await local('get amber')).code, 1);
  assert.equal((await remote('get amber')).kind, 'error');
  assert.equal(events.filter((e) => e.type === 'command/done').length, 11);
  assert.doesNotMatch(JSON.stringify(events), /amber|violet/);
});

test('another invocation on the same agent cannot inherit a local receipt', async (t) => {
  const { remote, local, events, engine } = await setup(t);
  await local('set amber = violet');
  const recall = engine.recall.bind(engine);
  let nested;
  t.mock.method(engine, 'recall', (input) => {
    if (!nested) nested = Promise.resolve().then(() => remote('get amber'));
    return recall(input);
  });
  assert.equal((await local('get amber')).text, 'violet');
  assert.match((await nested).text, /found.*local headless/);
  assert.doesNotMatch(JSON.stringify(events), /amber|violet/);
});

test('regular Web commands remain readable, headless receipts stay private', async (t) => {
  const { remote, local, events } = await setup(t, {
    encryption: { mode: 'pq' },
    commandsOnly: true,
  });
  await local('set amber = violet');
  assert.equal((await local('get amber')).text, 'violet');
  assert.doesNotMatch(JSON.stringify(events), /amber|violet/);
  assert.equal((await remote('get amber')).text, 'violet');
});

test('Web redaction can also be enabled on an existing store', async (t) => {
  const { remote, local, events } = await setup(t, {
    encryption: { mode: 'local' },
    commandsOnly: true,
    privateCommands: true,
  });
  assert.equal((await remote('set amber = violet')).text, 'Saved.');
  assert.match((await remote('get amber')).text, /local headless/);
  assert.equal((await local('get amber')).text, 'violet');
  assert.doesNotMatch(JSON.stringify(events), /amber|violet/);
});

test('vault lock and disposal close the connection once and reject further access', async (t) => {
  const { remote, local, engine, close, dispose } = await setup(t);
  const read = t.mock.method(engine, 'recall');
  assert.equal((await remote('lock')).kind, 'success');
  assert.equal((await local('get amber')).code, 1);
  assert.match((await remote('set amber = violet')).text, /locked/);
  assert.equal(read.mock.callCount(), 0);
  dispose();
  assert.equal(close.mock.callCount(), 1);
});

test('only successful activity extends a vault deadline', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const { remote, close } = await setup(t, { idleLockSeconds: 1 });
  t.mock.timers.tick(750);
  assert.equal((await remote('set amber = violet')).text, 'Saved.');
  t.mock.timers.tick(500);
  assert.equal((await remote('invalid')).kind, 'error');
  assert.equal((await remote('get absent')).text, 'No memory found.');
  t.mock.timers.tick(500);
  assert.equal(close.mock.callCount(), 1);
  assert.match((await remote('get amber')).text, /locked/);
});

test('vault enforces the default timeout even before overdue timers run', async (t) => {
  for (const idleLockSeconds of [0, -1, 1.5, NaN, 86401, '300', null])
    assert.throws(
      () => apply({}, { encryption: { mode: 'vault' }, idleLockSeconds }),
      /idleLockSeconds/,
    );
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const { remote, close } = await setup(t);
  t.mock.timers.tick(300000);
  assert.match((await remote('get amber')).text, /locked/);
  assert.equal(close.mock.callCount(), 1);
});
