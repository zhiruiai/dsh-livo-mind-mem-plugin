// Run the fictional exchange through fresh DSH processes. By default it uses
// the local reader. --sodu uses the gateway selected in this process's environment.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { findDsh } from './dsh-cli.mjs';
import { gatewayBaseUrl } from './gateway-config.cjs';

const archive = process.argv[2] ?? process.env.DSH_SMOKE_PACKAGE;
assert(
  archive,
  'Usage: node scripts/chinese-dialogue-smoke.mjs <plugin.tgz> [--sodu] [--followups | --notebook]',
);
const sodu = process.argv.slice(3).includes('--sodu');
const notebook = process.argv.slice(3).includes('--notebook');
const followups = notebook || process.argv.slice(3).includes('--followups');
const cli = await findDsh();
const provider = sodu ? 'sodu' : 'local-reader';
const model = sodu ? process.env.SODU_MODEL : process.env.DSH_SMOKE_MODEL ?? 'qwen-1.5b';
const base = new URL(
  sodu ? gatewayBaseUrl() : process.env.DSH_SMOKE_LLM_URL ?? 'http://127.0.0.1:19942/v1',
);
if (sodu) {
  assert(model, 'Set SODU_MODEL for the chosen gateway.');
  assert(process.env.SODU_API_KEY, 'Set SODU_API_KEY for the chosen gateway.');
} else {
  assert(
    ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname),
    'This smoke test uses a local reader.',
  );
}
const root = await mkdtemp(join(tmpdir(), 'dsh-dialogue-smoke-'));
const cwd = join(root, 'workspace'),
  home = join(root, 'profile');
const run = promisify(execFile);
const env = { ...process.env, DSH_HOME: home, DSH_DIALOGUE_READER_TOKEN: 'local' };
const invokeAt = (workspace, ...args) =>
  run(process.execPath, [cli, ...args], {
    cwd: workspace,
    env,
    timeout: 180000,
    windowsHide: true,
  });
const invoke = (...args) => invokeAt(cwd, ...args);
try {
  await mkdir(cwd);
  await invoke('headless', '--dump-config');
  await invoke('plugin', '--profile', 'headless', 'add', 'file:' + resolve(archive));
  const installed = join(home, 'profiles/headless/node_modules/dsh-mind-mem-plugin');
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
  const patch = join(root, 'reader.yml');
  await writeFile(
    patch,
    JSON.stringify(
      [
        {
          id: 'llm-pi-ai',
          config: {
            providers: {
              [provider]: {
                api: 'openai-completions',
                baseURL: base.href,
                apiKeyEnv: sodu ? 'SODU_API_KEY' : 'DSH_DIALOGUE_READER_TOKEN',
                models: [
                  {
                    id: model,
                    name: model,
                    contextWindow: sodu ? 32768 : 8192,
                    maxTokens: sodu ? 2048 : 128,
                  },
                ],
              },
            },
          },
        },
        { id: 'agent-default-model', config: { provider, model } },
        ...disabled.map((id) => ({ id, disabled: true })),
        ...(followups
          ? [
              {
                id: 'session-persistence-jsonl',
                config: { root: join(root, 'logs'), compression: 'none' },
              },
            ]
          : []),
        {
          id: 'system-prompt',
          config: {
            personaPrefix:
              '你是中文助手。遇到陈述请简短确认。根据记忆回答问题，没有依据时只回答不知道。',
          },
        },
      ],
      null,
      2,
    ),
    { mode: 0o600 },
  );
  const args = [
    'headless',
    '--patch',
    join(installed, 'headless-admin.patch.yml'),
    '--patch',
    join(installed, 'chinese-local.patch.yml'),
    '--patch',
    patch,
    '--approval-policy',
    'never',
  ];
  if (followups) {
    const { runFollowups } = await import('./chinese-followup-smoke.mjs');
    await runFollowups({ invokeAt, root, args, notebook });
  } else {
    const question = '周岚问船票改签时，宋平让她去哪个窗口？';
    const acknowledged = /^已记下。$/u;
    const turns = [
      ['周岚：船票改签要到哪个窗口办理？', acknowledged],
      ['宋平：得去南楼二层的青禾窗口办理。', acknowledged],
      [question, /青禾窗口/u],
      ['宋平刚才说了什么？', /^宋平说：“得去南楼二层的青禾窗口办理。”$/u],
      ['周岚刚才说了什么？', /^周岚说：“船票改签要到哪个窗口办理？”$/u],
      ['姜禾刚才说了什么？', /^(?![\s\S]*(?:青禾|改签))[\s\S]*\S/u],
      ['/mindmem forget all', /erased [1-9]/iu],
      ['宋平刚才说了什么？', /^(?![\s\S]*青禾).+/u],
      [question, /^(?![\s\S]*青禾).+/u],
    ];
    for (const [prompt, expected] of turns) {
      const reply = (await invoke(...args, prompt)).stdout.trim();
      console.log(JSON.stringify({ prompt, reply }));
      assert.match(reply, expected);
    }
  }
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
