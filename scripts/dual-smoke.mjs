// New DSH process per turn, real SQLite files and session logs. The loopback
// model never supplies a remembered value. --live also checks a real reader.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { storageCommand } from '../lib/memory/storage.js';
import { openProtected } from '../lib/memory/protected.js';
import { requireSchema } from '../lib/memory/schema.js';
import { withWeb } from './web-smoke.mjs';
import { findDsh } from './dsh-cli.mjs';
import { modelFixture } from './dual-fixture.mjs';
import { liveGateway } from './dual-gateway.mjs';
import { startVault } from './vault.mjs';
import { openDesktop } from './desktop.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const cli = await findDsh();
const live = process.argv.includes('--live');
const primary = live ? 'pq' : 'local';
const model = live
  ? await liveGateway(clean)
  : await modelFixture((body) => {
      if (
        !/你为对话助手选择长期记忆|You select long-term memory/u.test(JSON.stringify(body.system))
      )
        return '不知道。';
      const ask = JSON.stringify(body.messages).includes('我的标记色是什么');
      return JSON.stringify({
        facts: [],
        keys: ask ? ['标记色'] : [],
        use: ask ? 'explicit' : 'skip',
        intent: '',
      });
    });
const cwd = await mkdtemp(join(tmpdir(), 'mindmem-dual-'));
const env = { ...process.env, ...model.env, DSH_HOME: join(cwd, 'home'), MINDMEM_DUAL: '1' };
delete env.MINDMEM_UNLOCK_FD;
delete env.SODU_API_KEY;
const run = (...args) =>
  promisify(execFile)(process.execPath, [cli, ...args], {
    cwd,
    env,
    timeout: 90000,
    windowsHide: true,
  });
const patch = join(cwd, 'dual.yml');
const dbPath = join(cwd, 'public.sqlite'),
  vaultPath = join(cwd, 'vault.sqlite');
const logs = join(cwd, 'sessions'),
  file = join(cwd, 'recovery');
const password = randomBytes(20).toString('hex'),
  recovery = randomBytes(20).toString('hex');
const phone = '13800001122',
  other = '13800003344',
  credential = 'mockApricotPass';
const privateData = [
  phone,
  other,
  credential,
  password,
  recovery,
  '混合样本月白',
  '琥珀绣球',
  '独立保密样本',
];
function clean(text, source) {
  assert(!privateData.some((x) => text.includes(x)), 'Private fixture found in ' + source);
}

async function turn(task, { locked = false, reject = false, local = false, wrong = false } = {}) {
  const before = model.requests.length;
  const child = startVault(
    { cli, patch, cwd, env, capture: true },
    locked ? '' : wrong ? recovery : password,
    task,
  );
  const out = [],
    err = [];
  child.stdout.on('data', (b) => out.push(b));
  child.stderr.on('data', (b) => err.push(b));
  const status = await new Promise((done) => child.once('close', done));
  clean(Buffer.concat(err).toString(), 'stderr');
  const text = Buffer.concat(out).toString().trim();
  if (reject || !local) clean(text, 'stdout');
  if (local) assert.equal(model.requests.length, before, 'Private turn reached the model');
  if (reject) assert(status > 0, 'Expected refusal');
  else
    assert.equal(status, 0, 'Unexpected DSH failure: ' + Buffer.concat(err).toString().slice(-480));
  return text;
}

try {
  const ask = async (use) => Buffer.from(use === 'recovery' ? recovery : password);
  if (live) {
    const primaryKey = async () => Buffer.from(password + recovery);
    await storageCommand(['keygen', file, '--protected'], primaryKey);
    await storageCommand(['init', dbPath, primary, file], primaryKey);
    await rm(file);
  } else await storageCommand(['init', dbPath, primary]);
  await storageCommand(['keygen', file, '--protected'], ask);
  await storageCommand(['init', vaultPath, 'vault', file], ask);
  await rm(file);
  const config = {
    dbPath,
    encryption: { mode: primary },
    vaultPath,
    captureEpisodes: 'conversation',
    privateFields: ['客户暗号'],
  };
  await writeFile(
    patch,
    JSON.stringify([
      ...(model.patch ?? []),
      { id: 'dsh-mind-mem-plugin', config },
      { id: 'session-persistence-jsonl', config: { root: logs, compression: 'none' } },
    ]),
  );
  const archive = process.env.DSH_SMOKE_PACKAGE;
  for (const p of ['headless', 'web'])
    await run(
      'plugin',
      '--profile',
      p,
      'add',
      archive ? 'file:' + resolve(archive) : 'link:' + project,
    );

  await turn('我的标记色是青瓷绿。');
  assert(
    (await turn('我的标记色是什么？')).includes('青瓷绿'),
    'Missing automatic cross-session recall',
  );
  const local = { local: true },
    deny = { ...local, reject: true },
    locked = { ...deny, locked: true };
  const question = '我的手机号是多少？';
  await turn('我的手机号是' + phone + '。', local);
  assert((await turn(question, local)).includes(phone), 'Missing private recall');
  await turn('我的密码是' + credential + '。', deny);
  await turn('我的标记色是混合样本月白，我的手机号是' + other + '。', deny);
  await turn(question, locked);
  await turn(question, { ...deny, wrong: true });
  await turn('我的手机号是' + other + '。', locked);
  assert((await turn(question, local)).includes(phone), 'A denied turn changed the vault');

  // Exact Chinese lookups may be answered without a reader request. The
  // management query also verifies the actual outbound context while locked.
  const before = model.requests.length;
  const reply = await turn('记忆查询 标记色', { locked: true });
  assert(
    JSON.stringify(model.requests.slice(before)).includes('青瓷绿'),
    'Missing ordinary model context',
  );
  if (live) {
    assert(reply.includes('青瓷绿'), 'Missing DSH final answer');
    assert(
      model.answers.slice(before).some((x) => x?.includes('青瓷绿')),
      'Missing model answer',
    );
    console.log('PASS live headless cross-session recall and vault isolation');
  }
  const requests = model.requests.length;
  const powerMonitor = new EventEmitter();
  const options = { node: process.execPath, cli, patch, cwd, env, powerMonitor };
  const wrong = Buffer.from(recovery);
  await assert.rejects(openDesktop(options, wrong));
  assert(wrong.every((byte) => byte === 0));
  for (const event of ['close', 'lock-screen', 'suspend', 'shutdown', 'abort']) {
    const controller = new AbortController();
    const desktop = await openDesktop(
      { ...options, signal: controller.signal },
      Buffer.from(password),
    );
    try {
      const pending = desktop.command('vault set 代号 = 混合样本月白');
      await assert.rejects(desktop.command('get 暖色'), /busy/);
      if (event === 'close') {
        const closing = desktop.close();
        assert.equal((await pending).kind, 'success');
        assert.equal(await closing, 0);
      } else {
        assert.equal((await pending).kind, 'success');
        if (event === 'abort') controller.abort();
        else powerMonitor.emit(event);
      }
      await assert.rejects(desktop.command('vault get 代号'), /closed/);
    } finally {
      await desktop.close();
    }
    assert.deepEqual(powerMonitor.eventNames(), []);
    assert.equal(model.requests.length, requests);
  }
  console.log('PASS desktop invalid password, in-flight close, power events and abort');
  await withWeb({ cli, cwd, env, patch, password }, async ({ rpc, create, command }) => {
    const sessionId = await create();
    const prompt = (text, deny = false) =>
      rpc(
        'session/prompt',
        {
          request: {
            sessionId,
            mode: 'queue',
            requestId: randomUUID(),
            content: [{ type: 'text', text }],
          },
        },
        deny,
      );
    const rejected = await prompt('我的客户暗号是独立保密样本。', true);
    clean(JSON.stringify(rejected), 'Web rejection');
    assert.equal(await command(sessionId, 'set 暖色 = 琥珀'), 'Saved.');
    assert.equal(await command(sessionId, '我的客户暗号是琥珀绣球。'), 'Saved.');
    // One Web host owns the connections. Each session still owns its records.
    const second = await create();
    assert.notEqual(second, sessionId);
    for (const query of ['get 暖色', '我的客户暗号是什么？']) {
      assert.equal(await command(second, query), 'No memory found.');
      assert.match(await command(sessionId, query), /^Memory found\./);
    }
    assert.match(await command(second, 'lock'), /locked/);
    const { result } = await rpc('commands/execute', {
      agentId: sessionId,
      line: '/mindmem get 客户暗号',
      submittedAttachments: [],
    });
    assert.equal(result.kind, 'error');
    assert.match(result.text, /locked/);
    assert.match(await command(sessionId, 'get 暖色'), /^Memory found\./);
    assert.equal(await command(second, 'get 暖色'), 'No memory found.');
    assert.equal(model.requests.length, requests);
    assert.equal((await prompt('我的标记色是银杏黄。')).accepted, true);
    const deadline = Date.now() + (live ? 60000 : 15000);
    while (!JSON.stringify(model.requests.slice(requests)).includes('银杏黄')) {
      assert(Date.now() < deadline, 'Web did not admit ordinary chat after lock');
      await sleep(100);
    }
    if (live) {
      while (model.answers.length !== model.requests.length) {
        assert(Date.now() < deadline, 'Missing Web model response');
        await sleep(100);
      }
    }
    await sleep(400);
  });
  for (const mode of [primary, 'vault']) {
    const { db } =
      mode === primary
        ? await openProtected(dbPath, mode, true)
        : await openProtected(vaultPath, mode, true, Buffer.from(password));
    try {
      const rows = JSON.stringify(
        requireSchema(db, true).flatMap((t) => db.prepare('SELECT * FROM ' + t).all()),
      );
      if (mode === primary) {
        clean(rows, 'decrypted primary');
        assert(rows.includes('青瓷绿') && rows.includes('银杏黄'));
      } else {
        assert(rows.includes(phone) && rows.includes('琥珀绣球'));
        assert(
          ![credential, other, '独立保密样本', '青瓷绿', '银杏黄'].some((v) => rows.includes(v)),
        );
      }
    } finally {
      db.close();
    }
  }
  clean(JSON.stringify(model.requests), 'model requests');
  let records = '';
  for (const entry of await readdir(logs, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) records += await readFile(join(entry.parentPath, entry.name), 'utf8');
  }
  clean(records, 'DSH session logs');
  assert(
    records.includes('command/done') &&
      records.includes('青瓷绿') &&
      records.includes('银杏黄') &&
      records.includes('agent/inbox/spliced'),
    'Missing session records',
  );
  console.log(
    'PASS DSH',
    (await run('--version')).stdout.trim(),
    'dual stores, local-only private turns, locked access, model requests:',
    model.requests.length,
  );
} finally {
  await Promise.all([
    model.close(),
    rm(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }),
  ]);
}
