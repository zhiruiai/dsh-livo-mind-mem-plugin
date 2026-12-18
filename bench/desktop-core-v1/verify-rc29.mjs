// Offline integrity and scoring check. No model service or database needed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'rc29-verify-'));
const file = (dir, name) => join(dir, name + '.json');
const load = (dir, name) => JSON.parse(readFileSync(file(dir, name)));
const hash = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const run = (script, ...args) =>
  execFileSync(process.execPath, [join(here, script + '.mjs'), ...args], {
    env: { ...process.env, DESK_CORE_SUITE: 'desktop-core-v12' },
    stdio: 'inherit',
  });
try {
  const old = join(here, '../desktop-core-v11');
  const dir = join(here, '../desktop-core-v12');
  const cli = join(here, '../desktop-core-validation');
  const sha = load(dir, 'candidate-lock').candidateSha256;
  assert.equal(load(old, 'candidate-lock').candidateSha256, sha);
  run('check-recall');
  run('blind-review', old, 'score', file(work, 'review'));
  assert.deepEqual(load(old, 'review'), load(work, 'review'));
  run(
    'compare',
    file(dir, 'mem0-native'),
    file(dir, 'baseline'),
    file(dir, 'candidate'),
    file(work, 'summary'),
  );
  assert.deepEqual(load(dir, 'summary'), load(work, 'summary'));
  const diagnostic = load(dir, 'matched-reader');
  const gold = load(dir, 'gold');
  const cases = load(dir, 'cases');
  assert.equal(diagnostic.suite, 'desktop-core-v12');
  assert.equal(diagnostic.rows.length, cases.length);
  assert.deepEqual(diagnostic.parameters, {
    model: 'qwen-1.5b',
    temperature: 0,
    max_tokens: 64,
    stream: false,
  });
  for (const [j, arm] of ['mem0-native', 'candidate'].entries()) {
    assert.equal(diagnostic.inputs[j], hash(file(dir, arm)));
    const report = load(dir, arm);
    let count = 0;
    for (const [i, row] of diagnostic.rows.entries()) {
      assert.equal(cases[i].id, row.id);
      const key = gold[row.id];
      const re = new RegExp('^(?:' + key.pattern + ')$', 'u');
      assert.ok(re.test(key.answer) && !re.test(''));
      const ok = !report.rows[i].writeFailed && re.test(row[arm].answer);
      assert.equal(row[arm].correct, ok);
      count += Number(ok);
    }
    assert.equal(diagnostic.counts[arm], count);
  }
  const matrix = load(cli, 'rc29-matrix');
  assert.equal(matrix.sha256, sha);
  assert.equal(matrix.matrix.length, 12);
  for (const version of ['0.2.2-rc.1', '0.2.2-rc.5']) {
    const entries = matrix.matrix.filter((r) => r.cli === version);
    assert.equal(new Set(entries.map((r) => r.test)).size, 6);
    assert.ok(entries.every((r) => r.ok && r.exitCode === 0));
  }
  const linked = load(cli, 'rc29-linked-rc5');
  assert.equal(linked.packageSha256, sha);
  assert.equal(linked.rows.length, 20);
  assert.ok(linked.rows.every((r) => r.passed && r.exitCode === 0));
  console.log('RC29 reports verified.');
} finally {
  rmSync(work, { recursive: true, force: true });
}
