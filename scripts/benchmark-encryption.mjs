// A new headless process for each command, then persistent authenticated Web RPCs.
// Build first. CLI args: [headlessPairs] [webPairs] [report.json] [serial|paired].
// Optional fourth arg captures first-open timings. Paired runs local and pq together.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { findDsh } from './dsh-cli.mjs';
import { withWeb } from './web-smoke.mjs';

const headless = Number(process.argv[2] ?? 6), web = Number(process.argv[3] ?? 120);
for (const n of [headless, web]) assert(Number.isSafeInteger(n) && n >= 0);
assert(headless + web > 0);
const schedule = process.argv[5];
if (schedule) assert(headless && !web && ['serial', 'paired'].includes(schedule));
const paired = schedule === 'paired';
const preload = schedule ? ['--import', new URL('./benchmark-open.mjs', import.meta.url).href] : [];
const project = fileURLToPath(new URL('../', import.meta.url));
const archive = process.env.DSH_SMOKE_PACKAGE;
const install = archive ? 'file:' + resolve(archive) : 'link:' + project;
const sha256 = schedule && archive ? createHash('sha256').update(await readFile(archive)).digest('hex') : undefined;
const cli = await findDsh();
const run = promisify(execFile);
const root = await mkdtemp(join(tmpdir(), 'mindmem-dsh-bench-'));
const suites = [];
const stats = {};

function summarize(samplesMs) {
  const sorted = samplesMs.toSorted((a, b) => a - b);
  const quantile = (p) => sorted[Math.ceil(sorted.length * p) - 1];
  return { n: sorted.length, p50Ms: quantile(.5), p95Ms: quantile(.95), samplesMs };
}

// Sequential interleaving rotates which mode goes first. Every read must match
// its corresponding Chinese write, including the untimed warm-up pairs.
async function measure(profile, n, warm) {
  const data = {};
  for (let round = 0; round < warm + n; round++) {
    const groups = paired ? [suites] : suites.map((_, j) => [suites[(round + j) % suites.length]]);
    for (const group of groups) {
      const field = '测试项目' + round, value = '青瓷绿' + round;
      for (const [verb, line, expected] of [
        ['set', 'set ' + field + ' = ' + value, 'Saved: ' + field],
        ['get', 'get ' + field, value],
      ]) {
        await Promise.all(group.map(async (suite) => {
          const start = performance.now();
          const result = await suite[profile](line);
          const ms = performance.now() - start;
          assert.equal(result, expected);
          if (round >= warm) (data[suite.mode + '.' + verb] ??= []).push(+ms.toFixed(3));
        }));
        if (paired) group.reverse();
      }
    }
    if (profile === 'headless') console.error(`CLI ${round + 1}/${n + warm} incl. warm-up`);
  }
  for (const [name, samples] of Object.entries(data)) stats[profile + '.' + name] = summarize(samples);
  if (schedule) {
    for (const { mode, cwd } of suites) {
      const times = (await readFile(join(cwd, 'opens.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
      assert.equal(times.length, 2 * (n + warm));
      assert(times.every(ms => Number.isFinite(ms) && ms >= 0));
      stats[profile + '.' + mode + '.open'] = {
        ...summarize(times.slice(2 * warm)), warmupMs: times.slice(0, 2 * warm),
      };
    }
  }
  console.table(Object.fromEntries(Object.entries(stats)
    .filter(([key]) => key.startsWith(profile + '.'))
    .map(([key, { n, p50Ms, p95Ms }]) => [key, { n, p50Ms, p95Ms }])));
}

async function persistent(index = 0) {
  if (index === suites.length) return measure('web', web, 12);
  const suite = suites[index];
  await withWeb(suite, async ({ create, command }) => {
    const id = await create();
    suite.web = (line) => command(id, line);
    await persistent(index + 1);
  });
}

try {
  for (const mode of paired ? ['local', 'pq'] : ['off', 'local', 'pq']) {
    const cwd = join(root, mode);
    await mkdir(cwd);
    const env = {
      ...process.env, DSH_HOME: join(cwd, 'home'),
      DEEPSEEK_API_KEY: 'local-fixture-only', DEEPSEEK_BASE_URL: 'http://127.0.0.1:1',
    };
    const node = async (...args) =>
      (await run(process.execPath, args, { cwd, env, windowsHide: true, timeout: 90000 })).stdout.trim();
    const storage = join(project, 'lib/memory/storage.js');
    const dbPath = join(cwd, 'memory.sqlite');
    if (mode === 'local') await node(storage, 'init', dbPath, mode);
    if (mode === 'pq') {
      const key = join(cwd, 'recovery');
      await node(storage, 'keygen', key);
      await node(storage, 'init', dbPath, mode, key);
      await rm(key); // normal DSH startup must not require the offline recovery key
    }
    const patch = join(cwd, 'test.yml');
    const config = { dbPath, encryption: { mode }, reasoner: false, mind: false };
    await writeFile(patch, JSON.stringify([{ id: 'dsh-mind-mem-plugin', config }]));
    for (const [profile, count] of Object.entries({ headless, web })) {
      if (count) await node(cli, 'plugin', '--profile', profile, 'add', install);
    }
    const admin = join(project, 'headless-admin.patch.yml');
    suites.push({
      mode, cli, cwd, env, patch, dbPath,
      headless: (line) => node(...preload, cli, 'headless', '--patch', admin, '--patch', patch, '/mindmem ' + line),
    });
  }
  const version = await run(process.execPath, [cli, '--version'], { env: suites[0].env, windowsHide: true });
  if (web) await persistent();
  if (headless) await measure('headless', headless, 1);
  for (const { mode, dbPath } of suites) {
    const bytes = await readFile(dbPath);
    assert.equal(bytes.toString('ascii', 0, 15) === 'SQLite format 3', mode === 'off');
    assert.equal(bytes.includes(Buffer.from('青瓷绿')), mode === 'off');
  }
  const report = { node: process.version, os: process.platform, dsh: version.stdout.trim(), schedule, sha256, stats };
  if (process.argv[4]) await writeFile(process.argv[4], JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
