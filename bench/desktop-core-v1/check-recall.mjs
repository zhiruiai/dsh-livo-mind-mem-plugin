// Separate the locked first answers from later development runs. The
// published pairwise scores are checked by compare.mjs, not by this tool.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const sha = (b) => createHash('sha256').update(b).digest('hex');
const read = async (name) => readFile(new URL('../' + name + '.json', import.meta.url));
const load = async (name) => JSON.parse(await read(name));
const archive = async (suite) => {
  const root = 'desktop-core-v' + suite + '/';
  const lock = await load(root + 'candidate-lock');
  assert.equal(lock.protocolSha256, sha(await read(root + 'protocol')));
  return lock.candidateSha256;
};

const rc28 = '014a479b8f8867cd7926ec7cd20490a073f836827b4c6f6e0d46a38078cac13f';
const rc32 = 'a34e631ab2d6d63770ea0843669a34ccd7c58c908aa5b5444cd6604b8bd6bb32';
const receiptBuild = 'd2c5512273940e29a8a087b376f9b5f01ea804989c73c11e3429b7761790d22b';
// Some rounds deliberately kept a reference other than the preceding candidate.
const rc40 = 'ea5f804d912aaaf720de2511746b29ac8bb08f79da7705824cac71ee18665ee7';
const references = { 11: rc28, 12: rc28, 13: rc32, 16: receiptBuild, 18: rc40 };
for (const suite of [9, 10, 11, 12, 13, 14, 15, 16, 17, 18]) {
  const root = 'desktop-core-v' + suite + '/';
  const cases = await load(root + 'cases');
  const gold = await load(root + 'gold');
  const protocol = await load(root + 'protocol');
  assert.equal(protocol.casesSha256, sha(await read(root + 'cases')));
  assert.equal(protocol.goldSha256, sha(await read(root + 'gold')));
  assert.equal(protocol.baselineSha256, references[suite] ?? await archive(suite - 1));
  assert.equal(cases.length, protocol.cases);
  assert.equal(new Set(cases.map((c) => c.id)).size, cases.length);
  const runs = [
    ['mem0', root + 'mem0-native', undefined],
    ['baseline', root + 'baseline', protocol.baselineSha256],
    ['candidate', root + 'candidate', await archive(suite)],
  ];
  if (suite === 9)
    runs.push(['development', 'desktop-core-validation/rc27-v9-development', await archive(10)]);
  if (suite <= 10)
    runs.push(['development', 'desktop-core-validation/rc28-v' + suite + '-development', rc28]);
  if (suite === 10)
    runs.push(['development', 'desktop-core-validation/rc29-v10-development', await archive(11)]);
  if (suite === 12)
    runs.push([
      'development',
      'desktop-core-validation/rc30-v12-development',
      '37bebde1ef954a60df8a1d5dcf6912a1522a8096d039e50617d18fd82d773e39',
    ]);
  if (suite === 10 || suite === 12)
    runs.push(['development', 'desktop-core-validation/rc32-v' + suite + '-development', rc32]);
  if (suite === 12)
    runs.push(['development', 'desktop-core-validation/rc33-v12-development', await archive(13)]);
  if (suite === 13)
    runs.push(['development', 'desktop-core-validation/rc34-v13-development', await archive(14)]);
  if (suite === 14)
    runs.push(['development', 'desktop-core-validation/rc35-v14-development', await archive(15)]);
  if (suite === 15)
    runs.push([
      'development',
      'desktop-core-validation/rc36-v15-development',
      'cf38c7d4fca2268122194090ec6a7046980c3c4f60f1f8c8e1a166009db6a436',
    ]);
  if (suite === 15)
    runs.push(['development', 'desktop-core-validation/rc37-v15-development', await archive(16)]);
  if (suite === 16)
    runs.push(['development', 'desktop-core-validation/rc38-v16-development', await archive(17)]);
  if (suite === 17) {
    runs.push(['development', 'desktop-core-validation/rc39-v17-development',
      '579c32858217d69c74496290f99f6005b24950b498ec67693dde116f23862481']);
    runs.push(['development', 'desktop-core-validation/rc40-v17-development', rc40]);
    runs.push(['development', 'desktop-core-validation/rc41-v17-development', await archive(18)]);
    runs.push(['mem0-raw', root + 'mem0-raw', undefined]);
    const raw = await load(root + 'extraction-raw');
    const control = await load(root + 'mem0-raw');
    const native = await load(root + 'mem0-native');
    assert.equal((await load(root + 'control-protocol')).protocolSha256, native.protocolSha256);
    assert.equal(control.controlProtocolSha256, sha(await read(root + 'control-protocol')));
    assert.equal(raw.casesSha256, protocol.casesSha256);
    assert.equal(raw.version, '3.3.1');
    assert.equal(raw.verbatim, true);
    assert.equal(raw.rows.length, cases.length);
    for (const [i, source] of raw.rows.entries()) {
      const row = control.rows[i];
      assert.equal(row.id, source.id);
      assert.deepEqual(source.audit, []);
      assert.deepEqual(source.writes, [1, 1]);
      assert.equal(source.writeFailed, row.writeFailed);
      assert.deepEqual([...source.results].sort(), [...cases[i].text].sort());
      assert.equal(source.context, source.results.join('\n'));
      assert.equal(row.evidence, '相关历史记录：\n' + source.context);
      assert.equal(row.reused, row.evidence === native.rows[i].evidence);
      if (row.reused) assert.equal(row.answer, native.rows[i].answer);
    }
  }
  if (suite === 18) {
    runs.push(['development', 'desktop-core-validation/rc42-v18-development',
      '350ac62aa6b6bb797ab70262d59c6f99de28557a4aff57daf7c70b62b7a3ccce']);
    runs.push(['development', 'desktop-core-validation/rc43-v18-development',
      '4ff97e1c6374e3f7ca003034bc6d01735622c04e36d4345418cf626ce433ce0d']);
    runs.push(['development', 'desktop-core-validation/rc44-v18-development',
      '318c1d12f7fa5941b77df03d219f2da51d663cbecddc42ede66803bbd5a69396']);
  }
  for (const [arm, name, expected] of runs) {
    const report = await load(name);
    assert.equal(report.arm, arm);
    assert.equal(report.packageSha256, expected);
    assert.equal(report.casesSha256, protocol.casesSha256);
    assert.equal(report.protocolSha256, sha(await read(root + 'protocol')));
    assert.equal(report.reader, protocol.model);
    assert.equal(report.cli, protocol.cli);
    assert.equal(report.total, cases.length);
    assert.equal(report.rows.length, cases.length);
    const counts = {
      16: { updates: 3, reasoning: 6, stable: 3 },
      17: { mapping: 6, comparison: 3, time_quantity: 3 },
      18: { elapsed: 6, quantity: 6 },
    };
    const n = protocol.cases / 3;
    const expectedSizes = counts[suite] ?? { updates: n, reasoning: n, stable: n };
    const correct = Object.fromEntries(Object.keys(expectedSizes).map(key => [key, 0]));
    const sizes = { ...correct };
    let unknown = 0;
    let reasoningWithBothInputs = 0;
    let correctWithBothInputs = 0;
    for (const [i, row] of report.rows.entries()) {
      const { category, id } = cases[i];
      assert.equal(row.id, id);
      assert.ok(Object.hasOwn(correct, category));
      assert.equal(row.answer, row.answer.trim());
      assert.equal(row.contextChars, [...row.evidence].length);
      if (!row.writeFailed) assert.equal(row.writes, protocol.writesEach);
      const accept = new RegExp('^(?:' + gold[id].pattern + ')$', 'u');
      const ok = !row.writeFailed && !!row.answer && accept.test(row.answer);
      assert.equal(row.correct, ok);
      if (ok && accept.test('不知道')) unknown++;
      if ((suite >= 17 || category === 'reasoning') && cases[i].text.every((s) => row.evidence.includes(s))) {
        reasoningWithBothInputs++;
        correctWithBothInputs += Number(ok);
      }
      sizes[category]++;
      correct[category] += Number(ok);
    }
    assert.deepEqual(sizes, expectedSizes);
    assert.equal(
      report.correct,
      Object.values(correct).reduce((n, v) => n + v, 0),
    );
    console.log(name, {
      ...correct,
      totalCorrect: report.correct,
      correctUnknown: unknown,
      reasoningWithBothInputs,
      correctWithBothInputs,
    });
  }
}
