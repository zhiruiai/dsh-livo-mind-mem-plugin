// Isolated fictional role reversal, independent of the PerLTQA records.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { findDsh } from '../../scripts/dsh-cli.mjs';
import { noEvidence } from '../../scripts/chinese-evidence-check.mjs';
import { sessionEvidence } from '../../scripts/chinese-followup-smoke.mjs';

const [file, digest, destination, mode] = process.argv.slice(2);
const hosted = mode === '--sodu';
const mem0Mode = hosted ? undefined : mode;
if (mem0Mode) assert(['raw', 'infer'].includes(mem0Mode));
assert(
  file && digest && destination,
  'Usage: node host-controls.mjs <archive> <sha256> <new result.json>',
);
const archive = resolve(file);
assert.equal(
  createHash('sha256')
    .update(await readFile(archive))
    .digest('hex'),
  digest,
);
const cli = await findDsh(),
  run = promisify(execFile);
const version = (await run(process.execPath, [cli, '--version'])).stdout.trim();
const root = await mkdtemp(join(tmpdir(), 'dsh-who-said-'));
const home = join(root, 'home'),
  env = { ...process.env, DSH_HOME: home, DSH_BENCH_TOKEN: 'local' };
const base = new URL(hosted ? process.env.SODU_BASE_URL : process.env.DSH_SMOKE_LLM_URL ?? 'http://127.0.0.1:19942/v1');
if (hosted) {
  assert.equal(base.href, 'https://base-ai.mdiri.com/v1');
  assert(process.env.SODU_API_KEY);
} else assert(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname));
const model = hosted ? 'sodu-prd-medium' : process.env.DSH_SMOKE_MODEL ?? 'qwen-1.5b';
const provider = hosted ? 'sodu' : 'local';
const invoke = (cwd, ...args) =>
  run(process.execPath, [cli, ...args], { cwd, env, timeout: 180000, windowsHide: true });
const rows = [];
try {
  await invoke(root, 'headless', '--dump-config');
  if (!mem0Mode) await invoke(root, 'plugin', '--profile', 'headless', 'add', 'file:' + archive);
  const baseline =
    mem0Mode && (await (await import('./mem0-control.mjs')).mem0Control(home, root, mem0Mode));
  const installed = join(home, 'profiles/headless/node_modules/dsh-mind-mem-plugin');
  const settings = join(root, 'reader.json');
  const off = [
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
  await writeFile(
    settings,
    JSON.stringify([
      { id: 'session-persistence-jsonl', config: { root: join(root, 'logs'), compression: 'none' } },
      {
        id: 'llm-pi-ai',
        config: {
          providers: {
            [provider]: {
              api: 'openai-completions',
              baseURL: base.href,
              apiKeyEnv: hosted ? 'SODU_API_KEY' : 'DSH_BENCH_TOKEN',
              models: [{ id: model, name: model, contextWindow: hosted ? 32768 : 8192, maxTokens: hosted ? 2048 : 128 }],
            },
          },
        },
      },
      { id: 'agent-default-model', config: { provider, model } },
      {
        id: 'system-prompt',
        config: {
          personaPrefix:
            '你是中文助手。根据记忆只回答当前提问的人的职业。缺乏依据时只说不知道。遇到陈述请简短确认。',
        },
      },
      ...off.map((id) => ({ id, disabled: true })),
    ]),
  );
  const args = [
    'headless',
    ...(!baseline
      ? [
          '--patch',
          join(installed, 'headless-admin.patch.yml'),
          '--patch',
          join(installed, 'chinese-local.patch.yml'),
        ]
      : []),
    '--patch',
    settings,
  ];
  const unknown = noEvidence;
  for (const [world, author, third] of [
    ['one', '纪栀', '薛淮'],
    ['two', '薛淮', '纪栀'],
  ]) {
    const cwd = join(root, world);
    await mkdir(cwd);
    async function turn(name, prompt, accept) {
      const ask = async (...patch) =>
        (await invoke(cwd, ...args, ...patch, '--approval-policy', 'never', prompt)).stdout;
      const logQuery = !baseline && /[？?]$/u.test(prompt);
      const { stdout, audit } = baseline
        ? await baseline(cwd, world, name, prompt, ask)
        : { stdout: await ask(...(logQuery ? ['--json'] : [])) };
      const final = logQuery ? stdout.trim().split(/\r?\n/u).map(line => JSON.parse(line)).find(e => e.type === 'final') : null;
      if (logQuery) assert.ok(final, 'Expected a completed native DSH query');
      const evidence = final ? await sessionEvidence(join(root, 'logs'), final.sessionId) : null;
      const reply = (final?.text ?? stdout).trim(),
        pass = accept(reply);
      const row = { world, name, prompt, reply, pass, ...(audit && { audit }), ...(evidence && {
        memoryInjected: Boolean(evidence.memory), memory: evidence.memory, outputTokens: evidence.outputTokens }) };
      rows.push(row);
      console.log(JSON.stringify(row));
    }
    await turn(
      'record',
      '我叫' + author + '，我的职业是花艺师。我的同事' + third + '是一名钟表修复师。',
      (r) => Boolean(r),
    );
    await turn(
      'author',
      author + '的职业是什么？',
      (r) => !unknown(r) && r.includes('花艺师') && !r.includes('钟表'),
    );
    await turn(
      'third-party',
      third + '的职业是什么？',
      (r) => !unknown(r) && /钟表(?:维修|修复)师/u.test(r) && !r.includes('花艺'),
    );
    const absent = (r) => unknown(r) && !/钟表|花艺/u.test(r);
    await turn('unmentioned', '陆洵的职业是什么？', absent);
    await turn('erase', '/mindmem forget all', (r) => /erased [1-9]/iu.test(r));
    await turn('erased-author', author + '的职业是什么？', absent);
    await turn('erased-third-party', third + '的职业是什么？', absent);
  }
  const passed = rows.filter((r) => r.pass).length;
  await writeFile(
    resolve(destination),
    JSON.stringify(
      {
        cli: version,
        sha256: digest,
        reader: model,
        ...(baseline && {
          arm: 'mem0-oss-3.3.1-' + mem0Mode,
          fixture: 'Task-authored functional regression used during RC9 development',
        }),
        finishedAt: new Date().toISOString(),
        passed,
        total: rows.length,
        rows,
      },
      null,
      2,
    ) + '\n',
    { flag: 'wx' },
  );
  if (!baseline)
    assert.equal(passed, rows.length, 'All role reversals and deletion controls should pass');
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
