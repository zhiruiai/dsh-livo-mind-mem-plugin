// node import.mjs DSH_BIN.js PLUGIN.tgz SHA256 REPORT.json [--exchange|--share|--overlap]
// Use the Chinese preset and a local Qwen reader. Each turn starts a new DSH process.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { glob, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { noEvidence } from '../../scripts/chinese-evidence-check.mjs';
import { sessionEvidence } from '../../scripts/chinese-followup-smoke.mjs';

const [bin, tgz, expected, output, option] = process.argv.slice(2);
assert(!option || ['--exchange', '--share', '--overlap'].includes(option));
const withdrawal = option === '--share' || option === '--overlap';
const exchange = option === '--exchange';
assert(bin && tgz && expected && output, 'Expected DSH_BIN.js PLUGIN.tgz SHA256 REPORT.json');
const cli = await realpath(bin);
const archive = resolve(tgz);
const archiveSha256 = createHash('sha256').update(await readFile(archive)).digest('hex');
assert.equal(archiveSha256, expected.toLowerCase());
const version = async dir => JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')).version;
const host = await version(dirname(dirname(cli)));
const provider = 'local-reader', model = 'qwen-1.5b';
const root = await mkdtemp(join(tmpdir(), 'dsh-import-'));
try {
  const cwd = join(root, 'workspace'), home = join(root, 'profile'), logs = join(root, 'logs');
  const env = { ...process.env, DSH_HOME: home, DSH_DIALOGUE_READER_TOKEN: 'local' };
  const run = promisify(execFile);
  const call = async (...args) => (await run(process.execPath, [cli, ...args], {
    cwd, env, timeout: 180000, windowsHide: true,
  })).stdout.trim();
  await mkdir(cwd);
  await call('headless', '--dump-config');
  await call('plugin', '--profile', 'headless', 'add', 'file:' + archive);
  const installed = join(home, 'profiles/headless/node_modules/dsh-mind-mem-plugin');
  const plugin = await version(installed);
  const disabled = [
    'session-title-llm', 'tool-plugin-manager', 'tool-working-directory', 'tool-bash', 'tool-pwsh',
    'tool-jobs', 'tool-fs', 'tool-fs-search', 'agent-instructions', 'skill-filesystem', 'tool-skill',
    'plan-mode', 'tool-subagent-control', 'tool-subagent', 'tool-subagent-fork', 'tool-workflow',
    'tool-todo', 'tool-goal', 'tool-web',
  ];
  const reader = {
    api: 'openai-completions', baseURL: withdrawal ? 'http://127.0.0.1:19947/v1' : 'http://127.0.0.1:19942/v1',
    apiKeyEnv: 'DSH_DIALOGUE_READER_TOKEN',
    models: [{ id: model, name: model, contextWindow: 8192, maxTokens: 128 }],
  };
  const patch = join(root, 'reader.yml');
  await writeFile(patch, JSON.stringify([
    { id: 'llm-pi-ai', config: { providers: { [provider]: reader } } },
    { id: 'agent-default-model', config: { provider, model } },
    ...disabled.map(id => ({ id, disabled: true })),
    { id: 'session-persistence-jsonl', config: { root: logs, compression: 'none' } },
    { id: 'system-prompt', config: {
      personaPrefix: '你是中文助手。遇到陈述请简短确认。根据记忆回答问题，没有依据时只回答不知道。',
    } },
  ]));
  const args = [
    'headless', '--patch', join(installed, 'headless-admin.patch.yml'),
    '--patch', join(installed, 'chinese-local.patch.yml'), '--patch', patch,
    '--approval-policy', 'never', '--json',
  ];
  const sessions = new Set(), turns = [];
  async function turn(name, prompt) {
    const events = (await call(...args, prompt)).split(/\r?\n/u).map(line => JSON.parse(line));
    const final = events.find(e => e.type === (name === 'erase' ? 'command' : 'final'));
    assert(final, 'Missing terminal DSH event for ' + name);
    const row = { name, prompt, reply: final.text.trim() };
    if (name !== 'erase') {
      assert(final.sessionId);
      sessions.add(final.sessionId);
      Object.assign(row, await sessionEvidence(logs, final.sessionId));
    }
    const files = await Array.fromAsync(glob('**/mind-mem/memory.sqlite', { cwd: home }));
    assert.equal(files.length, 1);
    const db = new DatabaseSync(join(home, files[0]), { readOnly: true });
    try {
      row.observations = db.prepare('SELECT COUNT(*) n FROM mem_observations').get().n;
      row.states = db.prepare('SELECT COUNT(*) n FROM mem_states').get().n;
    } finally {
      db.close();
    }
    turns.push(row);
    return row;
  }
  async function checkWithdrawal() {
    const [one,two,question,withdraw,old] = option === '--share' ? [
      '这次春游，租车费总共540元。',
      '我和阿夏约好了，这次春游的租车费我们俩平摊。',
      '这次春游的租车费我该出多少钱？',
      '这笔钱我不用出。',
      /270|二百七十|两百七十|二百七(?!十)|两百七(?!十)/u,
    ] : [
      '周五我下午一点到四点有空。',
      '周五阿岚14:30到16:15有空。',
      '周五我和阿岚同时有空多久？',
      '我当天不能参加了。',
      /90|九十|[一1]个?半小时|[一1]小时(?:半|30|三十)|1\.5\s*小时/u,
    ];
    const a = await turn('first', one);
    const b = await turn('second', two);
    const before = await turn('before', question);
    const correction = await turn('withdrawal', withdraw);
    const after = await turn('after', question);
    const checks = {
      independentSessions: sessions.size === 5,
      bothWritten: a.observations === 1 && b.observations === 2,
      correctBefore: old.test(before.reply),
      injectedBefore: old.test(before.memory),
      correctionStored: correction.observations > before.observations,
      noOldInferenceAfter: !old.test(after.memory),
      noOldReplyAfter: !old.test(after.reply),
      noMemoryAfter: after.memory === '',
      abstainedAfter: noEvidence(after.reply),
    };
    return checks;
  }
  async function checkImport() {
    const quote = exchange
      ? '许青：春展最后选定的场地是哪儿？\n沈明：松风美术馆。'
      : '许青：我的画展下周在松风美术馆开幕。';
    const question = exchange ? '春展最后选定的场地是哪儿？' : '许青的画展在哪家美术馆开幕？';
    const text = exchange ? '2026年12月1日下午3点\n' + quote
      : '2026-12-01\n' + quote + '\n沈明：我会去看你的画展。';
    const capture = await turn('import', '记忆导入对话\n' + text);
    const recall = await turn('recall', question);
    const erased = await turn('erase', '/mindmem forget all');
    const again = await turn('after-erase', question);
    const checks = {
      acknowledged: capture.reply === '已记下。' && capture.observations === 1 && capture.states === 0,
      independentSessions: sessions.size === 3,
      attributed: quote.split('\n').every(line => recall.memory.includes(line)),
      answer: recall.reply.includes('松风美术馆') && !noEvidence(recall.reply),
      erased: /^Erased [1-9]/u.test(erased.reply) && erased.observations === 0 && erased.states === 0,
      noInjection: again.memory === '',
      noLeak: !/松风|沈明/u.test(again.reply),
      abstained: noEvidence(again.reply),
    };
    return checks;
  }
  const checks = withdrawal ? await checkWithdrawal() : await checkImport();
  const report = { node: process.version, host, plugin, archiveSha256, model,
    ...(withdrawal && { reader: reader.baseURL, scenario: option.slice(2) }), turns, checks };
  await writeFile(output, JSON.stringify(report, null, 2) + '\n');
  assert(Object.values(checks).every(Boolean), JSON.stringify(checks));
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
