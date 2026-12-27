import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { apply } from '../lib/harness/plugin.js';
import { MemoryEngine } from '../lib/memory/engine.js';

const owner = { role: 'r', speaker: 'u', subject: 'u', audience: ['u'], command: true };
const define = 'set 发布 = 测试 > 打包 > 上线';
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'mind-flow-'));
  const connections = [];
  t.after(() => {
    for (const conn of connections) conn.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  const path = join(dir, 'db');
  let time = 10;
  function connect() {
    const db = new MemoryEngine(path);
    connections.push(db);
    const run = (op, extra) =>
      db.workflow({ ...owner, text: 'flow ' + op, at: ++time, id: randomUUID(), ...extra });
    function ok(op, extra) {
      const result = run(op, extra);
      assert.equal(result.kind, 'success', result.text);
      return result.text;
    }
    const start = () => ok('start 发布').match(/[a-f0-9]{16}/u)[0];
    const reject = (op, extra) => assert.equal(run(op, extra).kind, 'error', op);
    return { db, ok, reject, start };
  }
  const sql = new DatabaseSync(path);
  connections.push(sql);
  return { ...connect(), connect, sql, path };
}

test('private native commands only, including when automatic capture is disabled', (t) => {
  function command(config, header = { cwd: '.' }) {
    let definition;
    apply(
      {
        get: () => undefined,
        effect: (init) => t.after(init()),
        inject: (_, fn) => fn({ commands: { register: (def) => (definition = def) } }),
        on: () => assert.fail('unexpected model hook'),
      },
      { dbPath: ':memory:', commandsOnly: true, ...config },
    );
    assert.equal(definition.recordInput, false);
    return definition.handler({
      agent: { session: { id: 's', header } },
      rawInput: 'flow ' + define,
      commandId: randomUUID(),
      signal: new AbortController().signal,
    }).kind;
  }
  assert.equal(command({ userId: 'u' }), 'error');
  assert.equal(command({ workflows: true }), 'error');
  const config = { userId: 'u', workflows: true };
  assert.equal(command(config, { origin: 'subagent' }), 'error');
  assert.equal(command(config), 'success');
});

test('one run across connections, evidence from distinct trials, explicit promotion and rollback', (t) => {
  const { ok, reject, start, connect } = setup(t);
  const other = connect();
  ok(define);
  const first = start();
  assert.equal(other.start(), first);
  for (let i = 0; i < 2; i++) reject('pass 发布 0000000000000000', { id: 'invalid' });
  reject('fail 发布 ' + first + ' 4 = 先核对版本');
  ok('fail 发布 ' + first + ' 2 = 先核对版本');
  const trial = other.start();
  assert.notEqual(trial, first);
  reject('pass 发布 ' + first);
  reject('undo 发布');
  const id = randomUUID();
  other.ok('pass 发布 ' + trial, { id });
  ok('pass 发布 ' + trial, { id });
  reject('accept 发布');
  assert.match(ok('show 发布'), /试用.*先核对版本.*1\/2/u);
  ok('fail 发布 ' + start() + ' 2');
  assert.match(ok('show 发布'), /第 2 步.*2 次/u);
  ok('pass 发布 ' + start());
  reject('accept 发布');
  ok('cancel 发布 ' + start());
  reject('accept 发布');
  other.ok('pass 发布 ' + other.start());
  assert.match(ok('show 发布'), /试用.*2\/2/u);
  ok('accept 发布');
  assert.match(other.ok('show 发布'), /已采纳.*先核对版本/u);
  ok('fail 发布 ' + start() + ' 2 = 检查标签');
  for (let i = 0; i < 2; i++) ok('pass 发布 ' + start());
  ok('accept 发布');
  assert.doesNotMatch(ok('show 发布'), /先核对版本/u);
  ok('undo 发布');
  assert.match(ok('show 发布'), /已采纳.*先核对版本/u);
  ok('undo 发布');
  assert.doesNotMatch(ok('show 发布'), /先核对版本|检查标签/u);
  reject('undo 发布');
});

test('invalid input leaves no workflow table, private flow data stays out of conversation records', (t) => {
  const { sql, ok, reject } = setup(t);
  for (const op of [
    'set 密码 = A > B',
    'set x = 12345678901 > B',
    'set x = A >> B',
    'set x = A',
    'set x = A > B\n其他',
    'set x = A > B\u202e',
    'show 发布',
  ])
    reject(op);
  for (const extra of [{ speaker: 'b' }, { audience: ['u', 'b'] }, { command: false }])
    reject(define, extra);
  assert.equal(
    sql.prepare("SELECT 1 FROM sqlite_schema WHERE name='mem_workflows'").get(),
    undefined,
  );
  ok(define);
  reject('set 发布 = 覆盖 > 审核');
  assert.match(ok('list'), /发布/u);
  for (const extra of [{ role: 'other' }, { speaker: 'v', subject: 'v', audience: ['v'] }]) {
    reject('show 发布', extra);
    assert.doesNotMatch(ok('list', extra), /发布/u);
  }
  for (const table of ['mem_states', 'mem_observations', 'mem_topic_links'])
    assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n, 0);
});

test('forget is scoped, atomic and blocks stale updates including replay after recreation', (t) => {
  const { db, sql, ok, reject, start } = setup(t);
  ok(define, { id: 'original' });
  const ticket = start();
  ok(define, { role: 'other' });
  db.forget({ ...owner, id: 'ordinary', key: '发布', at: 13 });
  assert.equal(ticket, start());
  ok('forget 发布', { id: 'forget' });
  reject(define, { at: 12 });
  reject('show 发布');
  ok(define);
  ok('forget 发布', { id: 'forget' });
  reject('pass 发布 ' + ticket);
  sql.exec(
    "CREATE TRIGGER block BEFORE DELETE ON mem_workflows BEGIN SELECT RAISE(ABORT,'blocked'); END",
  );
  const erase = () => db.forget({ ...owner, id: 'clear', at: 100 });
  assert.throws(erase, /blocked/);
  ok('show 发布');
  sql.exec('DROP TRIGGER block');
  assert.equal(erase().deleted, 1);
  reject('show 发布');
  reject(define, { at: 99 });
  ok('show 发布', { role: 'other' });
  ok(define, { at: 101, id: 'original' });
  reject('show 发布');
  assert.equal(
    sql.prepare("SELECT digest FROM mem_receipts WHERE id='original'").get().digest,
    null,
  );
});

test('a replacement starts fresh and the rolling outcome window drops old failures', (t) => {
  const { ok, reject, start } = setup(t);
  ok(define);
  ok('fail 发布 ' + start() + ' 2 = 初稿');
  ok('pass 发布 ' + start());
  const ticket = start();
  reject('fail 发布 ' + ticket + ' 2 = 密码 1234');
  ok('fail 发布 ' + ticket + ' 2 = 改稿');
  ok('pass 发布 ' + start());
  reject('accept 发布');
  assert.match(ok('show 发布'), /改稿.*1\/2/u);
  ok('undo 发布');
  assert.doesNotMatch(ok('show 发布'), /初稿|改稿/u);
  for (let i = 0; i < 11; i++) ok('pass 发布 ' + start());
  const report = ok('show 发布');
  assert.match(report, /最近 12 次运行，成功 12 次/u);
  assert.doesNotMatch(report, /曾失败/u);
});

test('an unexpected workflow table cannot be treated as a valid checklist', (t) => {
  const { sql, ok } = setup(t);
  sql.exec('CREATE TABLE mem_workflows (name TEXT, payload TEXT)');
  assert.throws(() => ok('list'), /Incompatible workflow schema/);
  assert.throws(() => ok(define), /Incompatible workflow schema/);
});
