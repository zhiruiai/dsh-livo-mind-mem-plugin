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
  for (const [rc, expected] of [
    [29, sha],
    [30, '37bebde1ef954a60df8a1d5dcf6912a1522a8096d039e50617d18fd82d773e39'],
    [32, 'a34e631ab2d6d63770ea0843669a34ccd7c58c908aa5b5444cd6604b8bd6bb32'],
  ]) {
    const matrix = load(cli, 'rc' + rc + '-matrix');
    assert.equal(matrix.sha256, expected);
    assert.equal(matrix.matrix.length, 12);
    for (const version of ['0.2.2-rc.1', '0.2.2-rc.5']) {
      const entries = matrix.matrix.filter((r) => r.cli === version);
      assert.deepEqual(entries.map((r) => r.test).sort(), [
        'chinese',
        'contacts',
        'followups',
        'headless',
        'notebook',
        'web',
      ]);
      for (const r of entries) {
        assert.equal(r.ok, r.exitCode === 0);
        if (['headless', 'web'].includes(r.test)) {
          assert.ok(r.ok && r.assertions.length);
          continue;
        }
        assert.equal(r.expected, { contacts: 14, followups: 20, chinese: 9, notebook: 9 }[r.test]);
        assert.equal(r.turns.length, r.expected);
        if (r.test !== 'chinese') {
          const passed = r.turns.filter((t) =>
            r.test === 'contacts' ? t.pass : t.answerOk && t.evidenceOk,
          ).length;
          assert.equal(r.passed, passed);
        }
        assert.equal(r.ok, r.passed === r.expected);
      }
    }
    console.log(
      'RC' + rc,
      matrix.matrix.filter((r) => r.ok).length + '/12 groups',
      matrix.matrix.reduce((n, r) => n + (r.passed ?? 0), 0) + '/104 turns',
    );
  }
  const linked = load(cli, 'rc29-linked-rc5');
  assert.equal(linked.packageSha256, sha);
  assert.equal(linked.rows.length, 20);
  assert.ok(linked.rows.every((r) => r.passed && r.exitCode === 0));
  console.log('Chinese benchmark reports verified.');
} finally {
  rmSync(work, { recursive: true, force: true });
}
