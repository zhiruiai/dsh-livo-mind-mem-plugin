// Offline integrity and scoring check. No model service or database needed.
import '../international-rc35/scorecard.mjs';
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
const run = (suite, script, ...args) =>
  execFileSync(process.execPath, [join(here, script + '.mjs'), ...args], {
    env: { ...process.env, DESK_CORE_SUITE: 'desktop-core-v' + suite },
    stdio: 'inherit',
  });
try {
  const old = join(here, '../desktop-core-v11');
  const folder = (n) => join(here, '../desktop-core-v' + n);
  const cli = join(here, '../desktop-core-validation');
  const sha = load(folder(12), 'candidate-lock').candidateSha256;
  const rc33 = load(folder(13), 'candidate-lock').candidateSha256;
  const rc34 = load(folder(14), 'candidate-lock').candidateSha256;
  const rc35 = load(folder(15), 'candidate-lock').candidateSha256;
  const rc36 = 'cf38c7d4fca2268122194090ec6a7046980c3c4f60f1f8c8e1a166009db6a436';
  const receiptBuild = 'd2c5512273940e29a8a087b376f9b5f01ea804989c73c11e3429b7761790d22b';
  const rc42 = '350ac62aa6b6bb797ab70262d59c6f99de28557a4aff57daf7c70b62b7a3ccce';
  const rc43 = '4ff97e1c6374e3f7ca003034bc6d01735622c04e36d4345418cf626ce433ce0d';
  const rc44 = '318c1d12f7fa5941b77df03d219f2da51d663cbecddc42ede66803bbd5a69396';
  const rc41 = load(folder(18), 'candidate-lock').candidateSha256;
  assert.equal(rc41, '32789d9a63af01f002d0b2e5c383bdb11451c26324b1b61d1f2ecb6ff6198635');
  const rc40 = 'ea5f804d912aaaf720de2511746b29ac8bb08f79da7705824cac71ee18665ee7';
  const rc39 = '579c32858217d69c74496290f99f6005b24950b498ec67693dde116f23862481';
  const rc38 = load(folder(17), 'candidate-lock').candidateSha256;
  assert.equal(rc38, '547089c70a7c4f7b4cf29efeb36b112679e2b0f51386c09bef6c221cfe3696a8');
  const rc37 = load(folder(16), 'candidate-lock').candidateSha256;
  assert.equal(rc37, '582cbefe917cf515e0658e62521e56c9e89aa4c894fcd828f5e48587e315f53e');
  for (const [file, archive] of [
    ['rc36-import', receiptBuild],
    ['rc37-exchange', rc37],
    ['rc38-exchange', rc38],
  ]) {
    const imports = load(cli, file);
    assert.equal(imports.archiveSha256, archive);
    assert.equal(imports.host, '0.2.2-rc.5');
    assert.deepEqual(Object.values(imports.checks), Array(8).fill(true));
    const [capture, recall, erase, after] = imports.turns;
    assert.equal(capture.observations, 1);
    assert.equal(capture.states, 0);
    assert.equal(capture.reply, '已记下。');
    const lines = capture.prompt.split('\n').slice(2);
    assert.ok(recall.memory.includes(lines[0]));
    if (archive === rc37 || archive === rc38) assert.ok(recall.memory.includes(lines[1]));
    assert.equal(recall.reply.replace(/。$/u, ''), '松风美术馆');
    assert.equal(erase.observations + erase.states, 0);
    assert.equal(after.prompt, recall.prompt);
    assert.equal(after.memory, '');
    assert.equal(after.reply, '不知道。');
  }
  assert.equal(rc35, 'c4bc990bd10aee9dceb4a703fa2933cab40d4117630a610d32daabdd39038ebd');
  assert.equal(rc34, '19ec70ad422fc33338b7b669e2420113b667898f13b0ab16aac054697aa43889');
  assert.equal(rc33, '7bd17fa937aab474123d1cf09fdcca0b5a680ecb6f9ca9a655978a8c46741d36');
  assert.equal(load(old, 'candidate-lock').candidateSha256, sha);
  run(12, 'check-recall');
  run(11, 'blind-review', old, 'score', file(work, 'review'));
  assert.deepEqual(load(old, 'review'), load(work, 'review'));
  for (const suite of [12, 13, 14, 15, 16, 17, 18]) {
    const dir = folder(suite);
    run(
      suite,
      'compare',
      file(dir, 'mem0-native'),
      file(dir, 'baseline'),
      file(dir, 'candidate'),
      file(work, 'summary' + suite),
    );
    assert.deepEqual(load(dir, 'summary'), load(work, 'summary' + suite));
    const diagnostic = load(dir, 'matched-reader');
    const gold = load(dir, 'gold');
    const cases = load(dir, 'cases');
    assert.equal(diagnostic.suite, 'desktop-core-v' + suite);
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
      const paired = diagnostic.rows.map((row, i) => [
        report.rows[i].correct,
        row[arm].correct,
        Boolean(report.rows[i].transportFailure),
      ]);
      const only = (which) => paired.filter((p) => !p[2] && p[which] && !p[1 - which]).length;
      console.log('v' + suite, arm, 'without outage', { hostOnly: only(0), readerOnly: only(1) });
    }
  }
  // The strict key misses one valid paraphrase. Verify the identical evidence
  // before interpreting the one-point difference between these two builds.
  const v16 = (name) => load(folder(16), name).rows;
  const previousAnswers = v16('baseline');
  const answers = v16('candidate');
  assert.deepEqual(
    answers.map((r) => r.evidence),
    previousAnswers.map((r) => r.evidence),
  );
  assert.deepEqual(
    answers.filter((r, i) => r.correct !== previousAnswers[i].correct).map((r) => r.id),
    ['pair-02'],
  );
  const replay38 = load(cli, 'rc38-v16-development');
  assert.equal(replay38.correct, 10);
  assert.deepEqual(replay38.rows.filter((r) => !r.correct).map((r) => r.id), ['pair-07', 'pair-11']);
  for (const [index, item] of load(folder(16), 'cases').entries()) {
    if (item.category !== 'reasoning') continue;
    const row = replay38.rows[index];
    assert.ok(!answers[index].correct && row.correct);
    assert.ok(item.text.every((quote) => row.evidence.includes(quote)));
  }
  const first = load(folder(17), 'candidate').rows;
  const replay40 = load(cli, 'rc40-v17-development').rows;
  assert.deepEqual(replay40.map(r => r.evidence), first.map(r => r.evidence));
  assert.deepEqual(replay40.filter((r, i) => r.correct !== first[i].correct).map(r => r.id), ['fresh-08']);
  const interruptedIds = new Set();
  for (const [arm, stage, expectedId] of [
    ['baseline', 'input-0', 'probe-12'],
    ['mem0-native', 'reader', 'probe-07'],
    ['candidate', 'reader', 'probe-17'],
  ]) {
    const interrupted = load(folder(13), arm).rows.filter((r) => r.transportFailure);
    assert.equal(interrupted.length, 1);
    assert.equal(interrupted[0].id, expectedId);
    interruptedIds.add(expectedId);
    assert.equal(interrupted[0].transportFailure, stage);
    assert.equal(interrupted[0].writeFailed, stage === 'input-0');
    assert.equal(interrupted[0].answer, '');
    assert.equal(interrupted[0].correct, false);
  }
  // Secondary sensitivity check only. Keep the full denominator in compare.mjs.
  for (const arm of ['candidate', 'baseline', 'mem0-native']) {
    const { rows } = load(folder(13), arm);
    const shared = rows.filter((r) => !interruptedIds.has(r.id));
    console.log(
      'v13 uninterrupted pairs',
      arm,
      shared.filter((r) => r.correct).length,
      '/',
      shared.length,
    );
  }
  // Known-case progress can include recovery from an earlier outage. Keep
  // that out of the fix/regression counts and report the shared trials.
  const previous = load(folder(13), 'candidate').rows;
  const replay = load(cli, 'rc34-v13-development').rows;
  const shared = replay.flatMap((row, i) => {
    const old = previous[i];
    assert.equal(row.id, old.id);
    if (old.transportFailure || row.transportFailure) return [];
    return [{ id: row.id, before: old.correct, after: row.correct }];
  });
  console.log('Known v13, complete pairs only', {
    trials: shared.length,
    before: shared.filter((r) => r.before).length,
    after: shared.filter((r) => r.after).length,
    fixed: shared.filter((r) => !r.before && r.after).map((r) => r.id),
    lost: shared.filter((r) => r.before && !r.after).map((r) => r.id),
  });
  for (const [rc, expected] of [
    [29, sha],
    [30, '37bebde1ef954a60df8a1d5dcf6912a1522a8096d039e50617d18fd82d773e39'],
    [32, 'a34e631ab2d6d63770ea0843669a34ccd7c58c908aa5b5444cd6604b8bd6bb32'],
    [33, rc33],
    [34, rc34],
    [35, rc35],
    [36, rc36],
    ['36-ack', receiptBuild],
    [37, rc37],
    [38, rc38],
    [39, rc39],
    [40, rc40],
    [41, rc41],
    [42, rc42],
    [43, rc43],
    [44, rc44],
  ]) {
    const matrix = load(cli, 'rc' + rc + '-matrix');
    assert.equal(matrix.sha256, expected);
    assert.equal(matrix.matrix.length, 12);
    if ([rc36, receiptBuild, rc37, rc39, rc40, rc41, rc42, rc43, rc44].includes(expected))
      assert.ok(matrix.matrix.every((r) => r.ok && r.exitCode === 0));
    if (rc === 38) {
      // Keep the original missed citations even though the isolated rerun passed.
      const missed = matrix.matrix.flatMap((group) =>
        (group.turns ?? []).filter((turn) => turn.evidenceOk === false)
          .map((turn) => [group.cli, group.test, turn.name]));
      assert.deepEqual(missed, [
        ['0.2.2-rc.1', 'followups', 'saturday-inference'],
        ['0.2.2-rc.5', 'followups', 'mint-elliptical-followup'],
      ]);
      const rerun = load(cli, 'rc38-followups-recheck');
      assert.equal(rerun.sha256, expected);
      const initial = matrix.matrix.find((r) => r.cli === rerun.cli && r.test === 'followups');
      assert.deepEqual(rerun.turns.map(t => t.prompt), initial.turns.map(t => t.prompt));
      assert.ok(rerun.turns.every(t => t.evidenceOk && t.answerOk));
    }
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
  for (const [scenario, expected] of [['share', '270元'], ['overlap', '90分钟']]) {
    const initial = load(cli, 'rc39-' + scenario);
    const fixed = load(cli, 'rc40-' + scenario);
    assert.equal(initial.archiveSha256, rc39);
    assert.equal(fixed.archiveSha256, rc40);
    for (const report of [initial, fixed]) {
      assert.equal(report.host, '0.2.2-rc.5');
      assert.equal(report.scenario, scenario);
      assert.equal(report.turns.length, 5);
      const [, , before, update, after] = report.turns;
      assert.equal(before.prompt, after.prompt);
      assert.ok(before.memory.includes(expected) && before.reply.includes(expected));
      assert.ok(update.observations > before.observations);
      assert.ok(!after.reply.includes(expected));
    }
    assert.deepEqual(initial.turns.map(t => t.prompt), fixed.turns.map(t => t.prompt));
    assert.ok(initial.turns[4].memory.length);
    assert.equal(fixed.turns[4].memory, '');
    assert.deepEqual(Object.values(fixed.checks), Array(9).fill(true));
  }
  const initialScope = load(cli, 'rc42-scope');
  assert.equal(initialScope.archiveSha256, rc42);
  assert.equal(Object.values(initialScope.checks).filter(Boolean).length, 6);
  for (const [version, digest] of [[42, rc42], [43, rc43], [44, rc44]]) {
    if (version >= 43) {
      const fixed = load(cli, 'rc' + version + '-scope');
      assert.equal(fixed.archiveSha256, digest);
      assert.equal(fixed.host, '0.2.2-rc.5');
      assert.deepEqual(initialScope.turns.map(t => t.prompt), fixed.turns.map(t => t.prompt));
      assert.deepEqual(Object.values(fixed.checks), Array(10).fill(true));
      for (const i of [2, 6]) {
        assert.equal(initialScope.turns[i].reply, '2小时');
        assert.equal(fixed.turns[i].memory, '');
        assert.match(fixed.turns[i].reply, /不知道/u);
      }
    }
    for (const [scenario, answers] of [
      ['elapsed', ['145分钟', '165分钟']],
      ['capacity', ['5个纸箱']],
    ]) {
      const report = load(cli, 'rc' + version + '-' + scenario);
      assert.equal(report.archiveSha256, digest);
      assert.equal(report.host, '0.2.2-rc.5');
      assert.equal(report.scenario, scenario);
      assert.equal(report.turns.length, answers.length * 5);
      assert.deepEqual(Object.values(report.checks), Array(answers.length * 7).fill(true));
      for (const [index, answer] of answers.entries()) {
        const [a, b, before, erase, after] = report.turns.slice(index * 5);
        assert.ok([a.prompt, b.prompt, answer].every(s => before.memory.includes(s)));
        assert.equal(before.reply.replace(/[。.]$/u, ''), answer);
        if (version >= 43 && answer === '165分钟') assert.equal(a.reply, '已记下。');
        if (version >= 43 && answer === '5个纸箱') assert.equal(b.reply, '已记下。');
        assert.equal(erase.prompt, '/mindmem forget all');
        assert.equal(erase.observations + erase.states, 0);
        assert.equal(after.prompt, before.prompt);
        assert.equal(after.memory, '');
        assert.match(after.reply, /不知道/u);
        assert.ok(!after.reply.includes(answer));
      }
    }
  }
  const linked = load(cli, 'rc29-linked-rc5');
  assert.equal(linked.packageSha256, sha);
  assert.equal(linked.rows.length, 20);
  assert.ok(linked.rows.every((r) => r.passed && r.exitCode === 0));
  const revision = load(cli, 'rc33-revision-rc5');
  assert.equal(revision.packageSha256, rc33);
  assert.equal(revision.cli, '0.2.2-rc.5');
  assert.equal(revision.rows.length, 16);
  assert.equal(revision.rows.filter((r) => r.expectedPattern).length, 9);
  for (const r of revision.rows) {
    const ok =
      r.exitCode === 0 &&
      (!r.expectedPattern || new RegExp('^(?:' + r.expectedPattern + ')$', 'u').test(r.actual));
    assert.ok(r.passed && ok, r.input);
  }
  const connected = load(cli, 'rc34-connected-rc5');
  assert.equal(connected.packageSha256, rc34);
  assert.equal(connected.cli, '0.2.2-rc.5');
  assert.equal(connected.rows.length, 24);
  const scored = connected.rows.filter((r) => r.expectedPattern);
  assert.equal(scored.length, 15);
  for (const r of connected.rows) {
    const ok =
      r.exitCode === 0 &&
      (!r.expectedPattern || new RegExp('^(?:' + r.expectedPattern + ')$', 'u').test(r.actual));
    assert.ok(r.passed && ok, r.input);
  }
  // Check provenance as well as the short replies. A correct guess after
  // erasure must not hide an old name or a calculation in the prompt.
  const turns = connected.rows;
  const evidenceAt = (n) => turns[n - 1].injected.join('\n');
  for (const [turn, premises] of [
    [3, [1, 2]],
    [4, [1, 2]],
    [16, [14, 15]],
    [17, [14, 15]],
    [22, [20, 21]],
  ]) {
    const injected = evidenceAt(turn);
    for (const premise of premises) assert.ok(injected.includes(turns[premise - 1].input));
    assert.ok(injected.includes(turns[turn - 1].actual));
  }
  for (const n of [9, 10]) {
    assert.match(evidenceAt(n), /晚霞/u);
    assert.doesNotMatch(evidenceAt(n), /青柠/u);
  }
  for (const n of [6, 12, 19, 24]) {
    assert.equal(turns[n - 2].input, '/mindmem forget all');
    assert.doesNotMatch(evidenceAt(n), /清泉学堂|五层|晚霞|青柠|画册|9本|包裹|星期一/u);
  }
  console.log('RC34 connected', connected.rows.filter((r) => r.passed).length, '/24 steps');
  console.log('Chinese benchmark reports verified.');
} finally {
  rmSync(work, { recursive: true, force: true });
}
