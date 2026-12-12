// Run from the repository. Only final scoring reads the separate answer key.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { glob, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { findDsh } from '../../scripts/dsh-cli.mjs';

const run = promisify(execFile),
  dir = dirname(fileURLToPath(import.meta.url));
const [archiveArg, expectedPackage, output] = process.argv.slice(2);
const flags = process.argv.slice(5);
assert(flags.every((flag) => ['--round9', '--round10', '--sodu', '--sodu-extractor'].includes(flag)));
const rounds = flags.filter((flag) => flag.startsWith('--round'));
assert(rounds.length <= 1, 'Select one frozen protocol');
const round = Number(rounds[0]?.slice('--round'.length) ?? 7);
const dataDir = join(dir, '..', 'c3-holdout-v' + round);
const hostedExtractor = flags.includes('--sodu-extractor');
assert(!hostedExtractor || round === 10, 'The hosted extraction arm belongs to the tenth round');
const extractor = hostedExtractor ? 'sodu-prd-medium' : 'Qwen2.5-1.5B-Instruct Q5_K_M';
assert(
  archiveArg && expectedPackage && output,
  'node host-reader.mjs <archive> <sha256> <new output.json>',
);
const archive = resolve(archiveArg),
  sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const read = async (name) => readFile(join(dataDir, name), 'utf8');
assert.equal(sha(await readFile(archive)), expectedPackage);
const previous = await stat(resolve(output)).catch((error) => {
  if (error.code !== 'ENOENT') throw error;
  return null;
});
assert.equal(previous, null, 'The output must be new before any reader call');
const protocolBytes = await read('protocol.json'),
  protocol = JSON.parse(protocolBytes);
assert.equal(
  sha(protocolBytes),
  {
    7: '5271e5175c5fd99f89b76f027896d5f84f39dee2007f2f2263e45a5c5400b974',
    9: '51894e05549cd089ecbc7b7d7db56b593ad86006a39855ba2b5c595490cc965b',
    10: 'f4aa5d57fbe65b79bdfbd6d3564fb09891ad56e406c71336d0c683e0c15dacd2',
  }[round],
);
const blind = await read('blind.json'),
  manifest = await read(round === 7 ? 'manifest.json' : 'infer-manifest.json');
assert.equal(sha(blind), protocol.inputs_sha256);
assert.equal(sha(manifest), round === 7 ? protocol.subset_sha256 : protocol.infer_sha256);
const cases = JSON.parse(blind),
  extractionIds = JSON.parse(manifest).ids,
  ids = extractionIds.slice(0, 8);
assert.equal(new Set(ids).size, 8);
const extracted = (await read(hostedExtractor ? 'infer-sodu/rows.jsonl' : 'infer/rows.jsonl'))
  .trim()
  .split(/\r?\n/u)
  .map((line) => JSON.parse(line));
const examples = ids.map((id) => {
  const example = cases.find((row) => row.id === id),
    matches = extracted.filter((row) => row.id === id);
  assert.equal(matches.length, 1);
  const source = matches[0];
  assert.ok(
    example &&
      example.choices.length >= 2 &&
      example.choices.length <= 4 &&
      example.text.length > 0,
  );
  assert.equal(source.audit.transportErrors.length + source.audit.sdkErrors.length, 0);
  if (hostedExtractor) {
    assert(source.audit.llm.length > 0, 'Require an audited SDK model call');
    assert(source.audit.llm.every((call) => call.model === extractor && call.status === 200 &&
      call.finish === 'stop' && call.shape === 'sdk-schema' &&
      /^[0-9a-f]{64}$/.test(call.promptHash) && /^[0-9a-f]{64}$/.test(call.resultHash)),
      'Require a completed native extraction with the expected model and schema');
  }
  assert.equal(typeof source.context, 'string');
  return { ...example, context: source.context };
});

const cli = await findDsh(),
  version = (await run(process.execPath, [cli, '--version'])).stdout.trim();
const hosted = flags.includes('--sodu');
const base = new URL(hosted ? process.env.SODU_BASE_URL : process.env.DSH_SMOKE_LLM_URL ?? 'http://127.0.0.1:19942/v1');
if (hosted) {
  assert.equal(base.href, 'https://base-ai.mdiri.com/v1', 'Use the authorized gateway for the public corpus');
  assert(process.env.SODU_API_KEY, 'Set SODU_API_KEY in the calling process');
} else {
  assert(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Use a local reader');
}
const root = join(
  tmpdir(),
  'mindmem-c3-journal-' + sha(resolve(output) + expectedPackage).slice(0, 20),
);
await mkdir(root, { recursive: true });
const pkg = 'dsh-benchmark-source',
  model = hosted ? 'sodu-prd-medium' : process.env.DSH_SMOKE_MODEL ?? 'qwen-1.5b';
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
const adapter = `import {randomUUID} from 'node:crypto';
export function apply(ctx, config) {
  ctx.on('agent/pre-step', async (_, next) => {
    const step=await next();
    if(step.kind!=='enter'||!config.context)return step;
    const at=step.messages.findLastIndex(m=>m.role==='user'&&m.source?.kind==='user');
    if(at<0)return step;
    const memory={id:randomUUID(),role:'user',source:{kind:'dsh-mind-mem-plugin',form:'recall'},content:[{type:'text',text:'相关历史记录：\\n'+config.context}]};
    return {...step,messages:step.messages.toSpliced(at,0,memory)};
  }, {prepend:true});
}`;

async function init(arm) {
  const home = join(root, arm),
    workspace = join(home, 'setup');
  await mkdir(workspace, { recursive: true });
  const env = { ...process.env, DSH_HOME: home, DSH_BENCH_LOCAL_KEY: 'local' };
  if (hosted) {
    env.NODE_OPTIONS = [env.NODE_OPTIONS, '--require "' + join(dir, 'observe-gateway.cjs').replaceAll('\\', '/') + '"'].filter(Boolean).join(' ');
  }
  const invoke = async (cwd, ...args) => {
    try {
      return {
        ...(await run(process.execPath, [cli, ...args], {
          cwd,
          env,
          timeout: 240000,
          windowsHide: true,
          maxBuffer: 8 * 1024 * 1024,
        })),
        exitCode: 0,
      };
    } catch (error) {
      if (args.includes('--json'))
        return {
          stdout: error.stdout ?? '',
          stderr: error.stderr ?? '',
          exitCode: error.code ?? error.signal ?? 'unknown',
        };
      throw new Error('Isolated DSH setup failed for ' + arm);
    }
  };
  await invoke(workspace, 'headless', '--dump-config');
  const modules = join(home, 'profiles', 'headless', 'node_modules');
  const overlays = [];
  if (arm === 'candidate') {
    if (!(await stat(join(modules, 'dsh-mind-mem-plugin', 'package.json')).catch(() => null)))
      await invoke(workspace, 'plugin', '--profile', 'headless', 'add', 'file:' + archive);
    overlays.push('--patch', join(modules, 'dsh-mind-mem-plugin', 'chinese-local.patch.yml'));
  } else {
    const adapterDir = join(modules, pkg);
    await mkdir(adapterDir, { recursive: true });
    await writeFile(
      join(adapterDir, 'package.json'),
      JSON.stringify({ name: pkg, type: 'module', main: 'index.mjs' }),
    );
    await writeFile(join(adapterDir, 'index.mjs'), adapter);
  }
  const readerFile = join(home, 'reader.json');
  const reader = [
    {
      id: 'llm-pi-ai',
      config: {
        providers: {
          'score-reader': {
            api: 'openai-completions',
            baseURL: base.href,
            apiKeyEnv: hosted ? 'SODU_API_KEY' : 'DSH_BENCH_LOCAL_KEY',
            models: [{ id: model, name: model, contextWindow: hosted ? 32768 : 8192, maxTokens: hosted ? 2048 : 64 }],
          },
        },
      },
    },
    { id: 'agent-default-model', config: { provider: 'score-reader', model } },
    ...off.map((id) => ({ id, disabled: true })),
  ];
  reader.push({
    id: 'session-persistence-jsonl',
    config: { root: join(home, 'logs'), compression: 'none' },
  });
  await writeFile(readerFile, JSON.stringify(reader));
  return {
    home,
    turn: (cwd, task, extra) =>
      invoke(
        cwd,
        'headless',
        ...overlays,
        '--patch',
        readerFile,
        ...(extra ? ['--patch', extra] : []),
        '--approval-policy',
        'never',
        '--json',
        '--',
        task,
      ),
  };
}

const instruction =
  '根据历史记录及问题，从下方选项中选一个最合适的答案。即使依据不足也请选一个。只输出所选选项对应的一个大写字母，不要输出解释、标点或其他文字。';
async function observedTurn(host, cwd, stage, source, patch) {
  const saved = join(cwd, stage + '.json'),
    marker = join(cwd, stage + '.started');
  if (await stat(saved).catch(() => null)) return JSON.parse(await readFile(saved, 'utf8'));
  // A crash after request dispatch must not silently issue a second answer.
  await writeFile(marker, 'started', { flag: 'wx' });
  const raw = await host.turn(cwd, source, patch);
  await writeFile(saved + '.tmp', JSON.stringify(raw));
  await rename(saved + '.tmp', saved);
  return raw;
}
async function transcript(home, sessionId) {
  const logs = join(home, 'logs');
  const files = await Array.fromAsync(glob('**/session*.jsonl', { cwd: logs }));
  const path = files.find((path) => path.split(/[\\/]/u).includes(sessionId));
  assert.ok(path, 'Committed DSH session must be accessible');
  return (await readFile(join(logs, path), 'utf8'))
    .trim()
    .split(/\r?\n/u)
    .map((line) => JSON.parse(line));
}
async function answer(arm, host, sample, index) {
  const cwd = join(host.home, 'world-' + index);
  await mkdir(cwd, { recursive: true });
  let acknowledgementErrors = 0;
  if (arm === 'candidate') {
    const recordPatch = join(cwd, 'record-only.json');
    await writeFile(
      recordPatch,
      JSON.stringify([
        {
          id: 'system-prompt',
          config: { personaPrefix: '本轮只录入用户提供的对话原句。请简短回答“收到”。' },
        },
      ]),
    );
    for (const [turn, source] of sample.text.entries()) {
      assert.equal(typeof source, 'string');
      const { stdout, exitCode } = await observedTurn(
        host,
        cwd,
        'input-' + turn,
        source,
        recordPatch,
      );
      const events = stdout
        .trim()
        .split(/\r?\n/u)
        .map((line) => JSON.parse(line));
      const session = events.find((e) => e.type === 'session');
      assert.ok(session, 'No native DSH session for input ' + index + '/' + turn);
      const log = await transcript(host.home, session.sessionId);
      const original = log.find(
        (e) => e.type === 'user/message' && e.data?.source?.kind === 'user',
      );
      assert.ok(
        original?.data?.content.some((p) => p.type === 'text' && p.text === source),
        'Actual human input must be committed',
      );
      if (exitCode !== 0 || !events.some((e) => e.type === 'final')) {
        const dbPath = join(host.home, 'profiles', 'headless', 'mind-mem', 'memory.sqlite');
        const db = new DatabaseSync(dbPath, { readOnly: true });
        let stored;
        try {
          stored = db
            .prepare('SELECT 1 FROM mem_observations WHERE id=? AND quote=?')
            .get(original.data.id, source.trim());
        } finally {
          db.close();
        }
        assert.ok(
          stored,
          'DSH input failed before the exact memory observation committed at scene ' +
            index +
            ' turn ' +
            turn,
        );
        acknowledgementErrors++;
      }
    }
  }
  const choices = sample.choices
    .map((choice, i) => String.fromCharCode(65 + i) + '．' + choice)
    .join('\n');
  const readPatch = [
    { id: 'system-prompt', config: { personaPrefix: instruction + '\n' + choices } },
  ];
  if (arm === 'mem0')
    readPatch.push({ insert: [{ id: pkg, name: pkg, config: { context: sample.context } }] });
  const patch = join(cwd, 'read.json');
  await writeFile(patch, JSON.stringify(readPatch));
  const { stdout, exitCode } = await observedTurn(host, cwd, 'reader', sample.query, patch);
  assert.equal(
    exitCode,
    0,
    'Answer generation failed in ' + arm + ' at scene ' + index + '; keep the first raw result',
  );
  const events = stdout
    .trim()
    .split(/\r?\n/u)
    .map((line) => JSON.parse(line));
  const finals = events.filter((e) => e.type === 'final');
  assert.equal(finals.length, 1);
  const actual = finals[0].text.trim();
  const gatewayCalls = hosted ? (await readFile(join(cwd, 'gateway.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line)).filter(call => call.question) : [];
  if (hosted) assert(gatewayCalls.length && gatewayCalls.every(call => call.model === model && call.status === 200));
  const history = await transcript(host.home, finals[0].sessionId);
  const user = (kind) =>
    history
      .filter((e) => e.type === 'user/message' && e.data?.source?.kind === kind)
      .flatMap((e) => e.data.content.filter((b) => b.type === 'text').map((b) => b.text));
  assert.deepEqual(user('user'), [sample.query]);
  const context = user('dsh-mind-mem-plugin').join('\n');
  if (arm === 'mem0')
    assert.equal(context, sample.context ? '相关历史记录：\n' + sample.context : '');
  const system = history
    .filter((e) => e.type === 'system/message')
    .flatMap((e) => e.data.message.content.filter((b) => b.type === 'text').map((b) => b.text))
    .join('\n');
  assert.ok(
    system.includes(instruction) && system.includes(choices),
    'Reader must receive the identical original choices as system instructions',
  );
  return {
    id: sample.id,
    arm,
    formatValid: /^[ABCD]$/u.test(actual) && actual.charCodeAt(0) - 65 < sample.choices.length,
    responseHash: sha(actual),
    answer: actual,
    contextSha256: sha(context),
    contextChars: [...context].length,
    turns: arm === 'candidate' ? sample.text.length : 0,
    acknowledgementErrors,
    ...(hosted && {gatewayCalls}),
  };
}

{
  const signature = JSON.stringify({
    expectedPackage,
    model,
    ...(hostedExtractor && { extractor }),
    cli: version,
    protocol: sha(protocolBytes),
    questions: sha(blind),
    ids,
    mem0: examples.map((x) => sha(x.context)),
  });
  const signatureFile = join(root, 'identity.json');
  if (await stat(signatureFile).catch(() => null))
    assert.equal(await readFile(signatureFile, 'utf8'), signature);
  else await writeFile(signatureFile, signature, { flag: 'wx' });
  const candidate = await init('candidate'),
    mem0 = await init('mem0'),
    rows = [];
  for (const [index, sample] of examples.entries()) {
    // Alternate the arm issued first to distribute reader load over the run.
    for (const arm of index % 2 ? ['mem0', 'candidate'] : ['candidate', 'mem0'])
      rows.push(await answer(arm, arm === 'candidate' ? candidate : mem0, sample, index));
    console.log('Completed paired scene ' + (index + 1) + '/' + examples.length);
  }
  // The very first access to the answer key follows all 16 observed answers.
  const goldText = await read('gold.json');
  assert.equal(sha(goldText), protocol.gold_sha256);
  const gold = JSON.parse(goldText);
  const result = rows.map(({ answer, ...row }) => ({
    ...row,
    correct: row.formatValid && answer === gold[row.id],
  }));
  const arms = Object.fromEntries(
    ['candidate', 'mem0'].map((arm) => {
      const sample = result.filter((r) => r.arm === arm);
      return [
        arm,
        {
          correct: sample.filter((r) => r.correct).length,
          total: sample.length,
          invalid: sample.filter((r) => !r.formatValid).length,
        },
      ];
    }),
  );
  const report = {
    packageSha256: expectedPackage,
    protocolSha256: sha(protocolBytes),
    cli: version,
    node: process.version,
    reader: model,
    mem0Extractor: extractor,
    instruction,
    comparison:
      'First eight IDs of the fixed ' + extractionIds.length + '-scene extraction subset. One fresh, real DSH query per arm. Candidate ingests prior turns in separate sessions. Mem0 OSS 3.3.1 infer=true supplies its native saved context through a DSH pre-step adapter. Identical options as a system prompt. Scores exact uppercase letters only.',
    finishedAt: new Date().toISOString(),
    run: process.env.DSH_BENCH_RUN_LABEL ?? 'initial',
    arms,
    rows: result,
  };
  await writeFile(resolve(output), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(arms));
}
