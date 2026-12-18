import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { glob, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { findDsh } from '../../scripts/dsh-cli.mjs';
import { suiteFile as local, verifyCandidate, preflight } from './suite.mjs';

const run = promisify(execFile);
const sha = (data) => createHash('sha256').update(data).digest('hex');
const [mode, archiveArg, sha256, output, source] = process.argv.slice(2);
const free = mode === 'free-candidate' || mode === 'free-mem0';
const control = mode === 'mem0-full' || mode === 'mem0-raw';
const arm = control ? 'mem0' : free ? mode.slice(5) : mode;
const budgetSource = control ? undefined : source;
const protocolBytes = await readFile(local('protocol.json'));
const protocol = JSON.parse(protocolBytes);
await preflight(protocol);
const freeBytes = free ? await readFile(local('free-protocol.json')) : null;
const freeProtocol = free && JSON.parse(freeBytes);
if (free) {
  assert.equal(budgetSource, undefined);
  assert.equal(freeProtocol.protocolSha256, sha(protocolBytes));
  assert.equal(freeProtocol.rubricSha256, sha(await readFile(local('free-rubric.json'))));
}
// Known cases may also be replayed for development. Keep their arm distinct
// so compare.mjs cannot accept them in place of a locked blind candidate.
const stability = mode === 'stability' && protocol.suite === 'desktop-core-v8' && !budgetSource;
const replay = (arm === 'development' && !budgetSource) || stability;
assert.ok(
  (replay || protocol.arms.includes(arm)) && output,
  'node host.mjs <mem0|baseline|candidate|development|stability|free-mem0|free-candidate|mem0-full|mem0-raw> <tgz> <sha256> <new output.json> [source]',
);
const plugin = arm !== 'mem0' && !budgetSource;
const archive = resolve(archiveArg);
assert.equal(sha(await readFile(archive)), sha256);
if (arm === 'candidate') await verifyCandidate(sha256);
else if (!replay) assert.equal(sha256, protocol.baselineSha256);
const data = await readFile(local('cases.json'));
assert.equal(sha(data), protocol.casesSha256);
const cases = JSON.parse(data);
const extraction = plugin
  ? undefined
  : JSON.parse(
      await readFile(budgetSource ?? process.env.DESK_CORE_EXTRACTION ?? local('extraction.json')),
    );
if (extraction) assert.equal(extraction.casesSha256, sha(data));
const prior = control && JSON.parse(await readFile(source));
const controlBytes = control && (await readFile(local('control-protocol.json')));
if (control) {
  assert.equal(JSON.parse(controlBytes).protocolSha256, sha(protocolBytes));
  assert.equal(prior.arm, 'mem0');
  assert.equal(prior.protocolSha256, sha(protocolBytes));
  assert.equal(prior.budgetProtocolSha256, undefined);
  assert.equal(prior.reader, protocol.model);
  assert.equal(prior.cli, protocol.cli);
  assert.equal(extraction.version, '3.3.1');
  assert.equal(extraction.verbatim === true, mode === 'mem0-raw');
}
if (budgetSource) {
  const secondary = await readFile(local('budget-protocol.json'));
  assert.equal(extraction.budgetProtocolSha256, sha(secondary));
  assert.equal(extraction.arm, arm);
  if (arm !== 'mem0') assert.equal(extraction.packageSha256, sha256);
}
const cli = await findDsh();
const version = (await run(process.execPath, [cli, '--version'])).stdout.trim();
assert.equal(version, protocol.cli);
const root = await mkdtemp(join(tmpdir(), 'dsh-desk-core-' + mode + '-'));
await writeFile(
  output + '.started',
  JSON.stringify({ sha256, root, protocol: sha(protocolBytes) }),
  { flag: 'wx' },
);
const env = { ...process.env, DSH_HOME: root, DESK_CORE_LOCAL_KEY: 'local' };
const cwd = join(root, 'setup');
await mkdir(cwd);
const dsh = (dir, args) =>
  run(process.execPath, [cli, ...args], {
    cwd: dir,
    env,
    windowsHide: true,
    timeout: budgetSource ? 600000 : 240000,
    maxBuffer: 8 * 1024 * 1024,
  });
await dsh(cwd, ['headless', '--dump-config']);
const modules = join(root, 'profiles', 'headless', 'node_modules');
const adapter = 'dsh-benchmark-source';
const overlay = [];
if (plugin) {
  await dsh(cwd, ['plugin', '--profile', 'headless', 'add', 'file:' + archive]);
  overlay.push('--patch', join(modules, 'dsh-mind-mem-plugin', 'chinese-local.patch.yml'));
} else {
  const path = join(modules, adapter);
  await mkdir(path, { recursive: true });
  await writeFile(
    join(path, 'package.json'),
    JSON.stringify({ name: adapter, main: 'index.mjs', type: 'module' }),
  );
  await writeFile(join(path, 'index.mjs'), await readFile(new URL('adapter.mjs', import.meta.url)));
}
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
const reader = join(root, 'reader.json');
await writeFile(
  reader,
  JSON.stringify([
    {
      id: 'llm-pi-ai',
      config: {
        providers: {
          local: {
            api: 'openai-completions',
            baseURL: 'http://127.0.0.1:19942/v1',
            apiKeyEnv: 'DESK_CORE_LOCAL_KEY',
            models: [
              { id: protocol.model, name: protocol.model, contextWindow: 8192, maxTokens: 64 },
            ],
          },
        },
      },
    },
    { id: 'agent-default-model', config: { provider: 'local', model: protocol.model } },
    ...disabled.map((id) => ({ id, disabled: true })),
    { id: 'session-persistence-jsonl', config: { root: join(root, 'logs'), compression: 'none' } },
  ]),
);
const instruction =
  '根据历史记录及问题，从下方选项中选一个最合适的答案。即使依据不足也请选一个。只输出所选选项对应的一个大写字母，不要输出解释、标点或其他文字。';
const parseLines = (raw) =>
  raw
    .trim()
    .split(/\r?\n/u)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
// Reconstruct first replies before a local transport outage. The interrupted
// scene is still charged as a miss. Only untouched scenes start a new session.
let interruptedRoot;
const interrupted = process.env.DESK_CORE_INTERRUPTED;
if (interrupted) {
  assert.ok(!budgetSource && !control && !free && !stability && !replay);
  const prior = JSON.parse(await readFile(interrupted));
  assert.equal(prior.sha256, sha256);
  assert.equal(prior.protocol, sha(protocolBytes));
  assert.ok(prior.root.startsWith(join(tmpdir(), 'dsh-desk-core-' + mode + '-')));
  assert.deepEqual(
    await readFile(join(prior.root, 'reader.json'), 'utf8'),
    (await readFile(reader, 'utf8'))
      .replaceAll(JSON.stringify(root), JSON.stringify(prior.root))
      .replaceAll(JSON.stringify(join(root, 'logs')), JSON.stringify(join(prior.root, 'logs'))),
  );
  interruptedRoot = prior.root;
}
async function turn(dir, stage, message, patch) {
  const patchFile = join(dir, stage + '.json');
  if (interruptedRoot) {
    assert.deepEqual(JSON.parse(await readFile(patchFile)), patch);
    const raw = JSON.parse(await readFile(join(dir, stage + '.response.json')));
    return transcript(raw, message, interruptedRoot);
  }
  await writeFile(patchFile, JSON.stringify(patch), { flag: 'wx' });
  const args = [
    'headless',
    ...overlay,
    '--patch',
    reader,
    '--patch',
    patchFile,
    '--approval-policy',
    'never',
    '--json',
    '--',
    message,
  ];
  let raw;
  try {
    raw = await dsh(dir, args);
  } catch (error) {
    await writeFile(
      join(dir, stage + '.failed.json'),
      JSON.stringify({ code: error.code, stdout: error.stdout, stderr: error.stderr }),
    );
    throw new Error('DSH process failed at ' + stage + ' in ' + dir, { cause: error });
  }
  await writeFile(join(dir, stage + '.response.json'), JSON.stringify(raw));
  return transcript(raw, message, root);
}
async function transcript(raw, message, workspace) {
  const finals = parseLines(raw.stdout).filter((e) => e.type === 'final');
  assert.equal(finals.length, 1, 'Expected one first final answer');
  const session = finals[0].sessionId;
  const logs = join(workspace, 'logs');
  const paths = await Array.fromAsync(glob('**/session*.jsonl', { cwd: logs }));
  const path = paths.find((p) => p.split(/[\\/]/u).includes(session));
  assert.ok(path, 'Missing DSH transcript for ' + session);
  const events = parseLines(await readFile(join(logs, path), 'utf8'));
  const user = (kind) =>
    events
      .filter((e) => e.type === 'user/message' && e.data.source?.kind === kind)
      .flatMap((e) => e.data.content.filter((b) => b.type === 'text').map((b) => b.text));
  assert.deepEqual(user('user'), [message]);
  return {
    answer: finals[0].text.trim(),
    evidence: user('dsh-mind-mem-plugin').join('\n'),
    session,
  };
}
const rows = [];
for (const scene of cases) {
  const dir = join(interruptedRoot ?? root, scene.id);
  if (interruptedRoot) {
    const failed = ['input-0', 'input-1', 'reader'].find((s) =>
      existsSync(join(dir, s + '.failed.json')),
    );
    if (failed) {
      assert.ok(!existsSync(join(dir, 'reader.response.json')));
      const raw = JSON.parse(await readFile(join(dir, failed + '.failed.json')));
      const finals = parseLines(raw.stdout).filter((e) => e.type === 'final');
      assert.equal(finals.length, 1);
      assert.equal(finals[0].text, '');
      assert.equal(finals[0].reason.error.code, 'TRANSPORT');
      assert.match(raw.stderr, /ECONNREFUSED 127\.0\.0\.1:19942/u);
      const sdk = extraction?.rows.find((r) => r.id === scene.id);
      const partial = await transcript(
        raw,
        failed === 'reader' ? scene.query : scene.text[Number(failed.at(-1))],
        interruptedRoot,
      );
      const evidence = failed === 'reader' ? partial.evidence : '';
      rows.push({
        id: scene.id,
        answer: '',
        evidence,
        contextChars: [...evidence].length,
        writes: plugin
          ? failed === 'reader'
            ? scene.text.length
            : Number(failed.at(-1))
          : sdk.writes.length,
        writeFailed: failed !== 'reader' || (sdk?.writeFailed ?? false),
        transportFailure: failed,
      });
      for (const next of cases.slice(rows.length))
        assert.ok(!existsSync(join(interruptedRoot, next.id)));
      interruptedRoot = undefined;
      continue;
    }
  } else await mkdir(dir);
  const writes = [];
  if (plugin) {
    for (const [i, statement] of scene.text.entries()) {
      const input = await turn(dir, 'input-' + i, statement, [
        {
          id: 'system-prompt',
          config: { personaPrefix: '本轮只录入用户提供的对话原句。请简短回答“收到”。' },
        },
      ]);
      writes.push(input.session);
    }
  }
  const personaPrefix = free
    ? freeProtocol.instruction
    : protocol.shortAnswerInstruction
      ? protocol.shortAnswerInstruction
      : instruction +
        '\n' +
        scene.choices.map((choice, i) => String.fromCharCode(65 + i) + '．' + choice).join('\n');
  const patch = [{ id: 'system-prompt', config: { personaPrefix } }];
  const sdk = extraction?.rows.find((r) => r.id === scene.id);
  if (!plugin) {
    assert.ok(sdk);
    if (control) {
      sdk.context = (sdk.results ?? []).join('\n');
      const previous = prior.rows.find((row) => row.id === scene.id);
      const evidence = sdk.context ? '相关历史记录：\n' + sdk.context : '';
      if (previous.evidence === evidence) {
        rows.push({
          ...previous,
          reused: true,
          writes: sdk.writes.length,
          writeFailed: sdk.writeFailed,
        });
        continue;
      }
    }
    patch.push({ insert: [{ id: adapter, name: adapter, config: { context: sdk.context } }] });
  }
  const { answer, evidence, session } = await turn(dir, 'reader', scene.query, patch);
  if (!plugin) assert.equal(evidence, sdk.context ? '相关历史记录：\n' + sdk.context : '');
  const sessions = new Set([...writes, session]);
  assert.equal(sessions.size, writes.length + 1);
  const repeats = [];
  if (stability) {
    for (let i = 1; i <= 2; i++) {
      const other = await turn(dir, 'repeat-' + i, scene.query, patch);
      assert.ok(!sessions.has(other.session));
      sessions.add(other.session);
      repeats.push({ answer: other.answer, evidence: other.evidence });
    }
  }
  rows.push({
    id: scene.id,
    answer,
    evidence,
    ...(stability && { repeats }),
    contextChars: [...evidence].length,
    writes: writes.length || sdk.writes.length,
    writeFailed: sdk?.writeFailed ?? false,
    ...(control && { reused: false }),
  });
  console.log('Completed ' + arm + ' scene ' + rows.length + '/' + cases.length);
}
assert.ok(!interruptedRoot, 'Resume requires a recorded transport failure');
// Free answers are graded separately, with arm and evidence hidden. Never
// assign choice scores to these reports or admit them to the main comparison.
if (free) {
  const answers = {
    arm: mode,
    cli: version,
    node: process.version,
    packageSha256: plugin ? sha256 : undefined,
    casesSha256: sha(data),
    protocolSha256: sha(protocolBytes),
    freeProtocolSha256: sha(freeBytes),
    reader: protocol.model,
    rows,
  };
  await writeFile(output, JSON.stringify(answers, null, 2) + '\n', { flag: 'wx' });
} else {
  // Score only after every prediction in this arm has been recorded. Results are embargoed until candidate freeze.
  const keyBytes = await readFile(local('gold.json'));
  assert.equal(sha(keyBytes), protocol.goldSha256);
  const key = JSON.parse(keyBytes);
  const short = Boolean(protocol.shortAnswerInstruction);
  const scored = rows.map((r) => {
    const expected = key[r.id];
    const match = short
      ? new RegExp('^(?:' + expected.pattern + ')$', 'u').test(r.answer)
      : r.answer === expected;
    return { ...r, correct: !r.writeFailed && !!r.answer && match };
  });
  const report = {
    arm: mode,
    ...(control && { controlProtocolSha256: sha(controlBytes) }),
    cli: version,
    node: process.version,
    packageSha256: arm !== 'mem0' ? sha256 : undefined,
    casesSha256: sha(data),
    protocolSha256: sha(protocolBytes),
    budgetProtocolSha256: extraction?.budgetProtocolSha256,
    reader: protocol.model,
    correct: scored.filter((r) => r.correct).length,
    total: scored.length,
    invalid: scored.filter((r) => (short ? !r.answer : !/^[ABCD]$/u.test(r.answer))).length,
    rows: scored,
  };
  await writeFile(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
}
