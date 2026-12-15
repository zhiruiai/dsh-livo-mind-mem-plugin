// Direct control for the fixed, open-answer bindings regression, not a held-out test.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile, copyFile, glob } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findDsh } from '../../scripts/dsh-cli.mjs';

const [mode, out] = process.argv.slice(2);
assert.ok(
  ['raw', 'native'].includes(mode) && out,
  'node bindings.mjs <native|raw> <new output.json>',
);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const source = await readFile(
  new URL('../desktop-core-validation/rc23-bindings.json', import.meta.url),
);
const fixtureSha256 = hash(source);
assert.equal(fixtureSha256, '6f1b9b01715ef90981bbbe09ed20c5fcb158aef46fc0658a706382fbd946c6e7');
const fixture = JSON.parse(source);
const root = await mkdtemp(join(tmpdir(), 'dsh-bindings-'));
const cwd = join(root, 'workspace');
await mkdir(cwd);
const cli = await findDsh();
const run = promisify(execFile);
const dsh = async (...args) => {
  // Some desktop cleanup jobs remove an empty temporary working directory
  // while extraction is still in progress, before the first reader session.
  await mkdir(cwd, { recursive: true });
  return (
    await run(process.execPath, [cli, ...args], {
      cwd,
      env: { ...process.env, DSH_HOME: root, DSH_OWNER_READER: 'local' },
      windowsHide: true,
      timeout: 240000,
    })
  ).stdout.trim();
};
assert.equal(await dsh('--version'), fixture.cli);
const pkg = JSON.parse(
  await readFile(new URL('../node_modules/mem0ai/package.json', import.meta.url)),
);
assert.equal(pkg.version, '3.3.1');
await writeFile(out + '.started', JSON.stringify({ mode, fixtureSha256 }), { flag: 'wx' });
await dsh('headless', '--dump-config');
const adapter = 'dsh-benchmark-source';
const modulePath = join(root, 'profiles', 'headless', 'node_modules', adapter);
await mkdir(modulePath, { recursive: true });
await writeFile(
  join(modulePath, 'package.json'),
  JSON.stringify({ name: adapter, main: 'index.mjs', type: 'module' }),
);
await copyFile(
  new URL('../desktop-core-v1/adapter.mjs', import.meta.url),
  join(modulePath, 'index.mjs'),
);
const disabled = [
  'session-title-llm',
  'tool-plugin-manager',
  'tool-working-directory',
  'tool-bash',
  'tool-pwsh',
  'tool-jobs',
  'tool-fs',
  'tool-fs-search',
  'agent-instructions',
  'skill-filesystem',
  'tool-skill',
  'plan-mode',
  'tool-subagent-control',
  'tool-subagent',
  'tool-subagent-fork',
  'tool-workflow',
  'tool-todo',
  'tool-goal',
  'tool-web',
];
const logs = join(root, 'logs');
const sessions = new Set();
async function answer(question, context) {
  const patch = join(root, 'reader.json');
  const provider = {
    api: 'openai-completions',
    baseURL: 'http://127.0.0.1:19942/v1',
    apiKeyEnv: 'DSH_OWNER_READER',
    models: [{ id: fixture.reader, name: fixture.reader, contextWindow: 8192, maxTokens: 128 }],
  };
  await writeFile(
    patch,
    JSON.stringify([
      { id: 'llm-pi-ai', config: { providers: { 'local-reader': provider } } },
      { id: 'agent-default-model', config: { provider: 'local-reader', model: fixture.reader } },
      ...disabled.map((id) => ({ id, disabled: true })),
      {
        id: 'system-prompt',
        config: {
          personaPrefix:
            '用户陈述请简短确认。对提问只答所问的事实，不加解释。根据以往记录无法确定时只答“不知道”。',
        },
      },
      { id: 'session-persistence-jsonl', config: { root: logs, compression: 'none' } },
      { insert: [{ id: adapter, name: adapter, config: { context } }] },
    ]),
  );
  const actual = await dsh(
    'headless',
    '--patch',
    patch,
    '--approval-policy',
    'never',
    '--',
    question,
  );
  const names = await Array.fromAsync(glob('**/session*.jsonl', { cwd: logs }));
  const fresh = names.filter((s) => !sessions.has(s));
  assert.equal(fresh.length, 1);
  sessions.add(fresh[0]);
  const events = (await readFile(join(logs, fresh[0]), 'utf8'))
    .trim()
    .split(/\r?\n/u)
    .map((line) => JSON.parse(line));
  const texts = (kind) =>
    events
      .filter((e) => e.type === 'user/message' && e.data.source?.kind === kind)
      .flatMap((e) => e.data.content.filter((b) => b.type === 'text').map((b) => b.text));
  assert.deepEqual(texts('user'), [question]);
  const injected = texts('dsh-mind-mem-plugin');
  assert.deepEqual(injected, context ? ['相关历史记录：\n' + context] : []);
  return { actual, injected };
}

process.env.MEM0_DIR = root;
process.env.MEM0_TELEMETRY = 'false';
const { Memory } = await import('mem0ai/oss');
const memory = new Memory({
  llm: {
    provider: 'openai',
    config: {
      model: fixture.reader,
      apiKey: 'local',
      baseURL: 'http://127.0.0.1:19945/v1',
      timeout: 300000,
      maxTokens: 2048,
    },
  },
  embedder: {
    provider: 'openai',
    config: {
      model: 'bge-small-zh-v1.5',
      apiKey: 'local',
      baseURL: 'http://127.0.0.1:19872/v1',
      embeddingDims: 512,
    },
  },
  vectorStore: { provider: 'memory', config: { dimension: 512, dbPath: join(root, 'vectors.db') } },
  historyDbPath: join(root, 'history.db'),
});
const userId = 'bindings-regression';
const infer = mode === 'native';
const rows = [];
for (const { input, expectedPattern } of fixture.rows) {
  if (!expectedPattern) {
    const added = await memory.add([{ role: 'user', content: input }], {
      userId,
      infer,
      metadata: { scene: userId },
    });
    rows.push({ input, operations: added.results.length });
  } else if (input === '/mindmem forget all') {
    await memory.deleteAll({ userId });
    rows.push({ input, operation: 'deleteAll' });
  } else {
    const found = await memory.search(input, { topK: 2, filters: { user_id: userId } });
    assert.ok(found.results.every((row) => row.metadata.scene === userId));
    const context = found.results.map((x) => x.memory).join('\n');
    const { actual, injected } = await answer(input, context);
    const passed = new RegExp('^(?:' + expectedPattern + ')$', 'u').test(actual);
    rows.push({ input, expectedPattern, actual, injected, passed });
    console.log('Question at step ' + rows.length + ' complete');
  }
}
const questions = rows.filter((row) => row.expectedPattern);
assert.equal(questions.length, 8);
const report = {
  cli: fixture.cli,
  reader: fixture.reader,
  version: pkg.version,
  fixtureSha256,
  infer,
  correct: questions.filter((r) => r.passed).length,
  total: questions.length,
  rows,
};
await writeFile(out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
