// Regenerate the README figure from the published, aggregate retrieval reports.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const file = (name) => new URL(name, import.meta.url);
const read = (name) => readFileSync(file(name), 'utf8').replaceAll('\r\n', '\n');
const load = (name) => JSON.parse(read(name + '.json'));
const zh = load('../perltqa-rc35/mixed.results');
const lm = load('./longmem-metrics');
const lo = load('./locomo-metrics');
const upstream = load('./scorer-metrics');
const sessions = lm.sessionAtTwo,
  user = upstream.longmemSessionAtTwo.userTargets;
const turns = lo.evidenceAtOnePerSpeaker;
for (const mode of ['mixed', 'semantic']) {
  const base = '../perltqa-rc35/' + mode;
  const data = load(base + '.results');
  const protocol = load(base + '.protocol');
  assert.equal(
    data.protocol_sha256,
    createHash('sha256')
      .update(read(base + '.protocol.json'))
      .digest('hex'),
  );
  assert.equal(
    data.arms.candidate.artifact,
    load('../desktop-core-v15/candidate-lock').candidateSha256,
  );
  assert.equal(data.overall.questions, protocol.questions);
  verifyCounts(data);
}
function chinese(rc, mode) {
  const data = load('../perltqa-rc' + rc + '/' + mode + '.results');
  assert.equal(data.mode, mode);
  assert.equal(data.base_protocol_sha256, zh.protocol_sha256);
  assert.equal(data.inputs_sha256, load('../perltqa-rc35/mixed.protocol').inputs_sha256);
  assert.equal(data.overall.questions, zh.overall.questions);
  assert.deepEqual(data.arms.mem0, zh.arms.mem0);
  const archive = load('../desktop-core-validation/rc' + rc + '-matrix').sha256;
  assert.equal(data.arms.candidate.artifact, archive);
  verifyCounts(data);
  return data;
}
function verifyReplays(mode, versions) {
  chinese(36, mode);
  const base = chinese(37, mode);
  for (const rc of versions) {
    const result = chinese(rc, mode);
    assert.equal(result.arms.candidate.rows_sha256, base.arms.candidate.rows_sha256);
    assert.deepEqual(result.overall, base.overall);
    assert.deepEqual(result.sections, base.sections);
  }
  return base;
}
verifyReplays('auto', [44]);
const imported = verifyReplays('explicit', [38, 42, 43, 44]);
function verifyCounts(data) {
  const sections = Object.values(data.sections);
  assert.equal(
    sections.reduce((n, r) => n + r.questions, 0),
    data.overall.questions,
  );
  const observed = data.overall.candidate_observed_reference;
  assert.equal(observed, sections.reduce((n, r) => n + r.candidate_observed_reference, 0));
  assert(data.overall.hit_at_2.candidate <= observed && observed <= data.overall.questions);
  for (const arm of ['candidate', 'mem0']) {
    const transport = data.arms[arm].transport;
    assert.equal(transport.non2xx + transport.fetchErrors + transport.bodyErrors, 0);
    for (const key of ['hit_at_1', 'hit_at_2']) {
      assert.equal(
        sections.reduce((n, r) => n + r[key][arm], 0),
        data.overall[key][arm],
      );
      assert(data.overall.hit_at_1[arm] <= data.overall.hit_at_2[arm]);
    }
  }
}
const qa = upstream.locomoOnePerSpeaker.qaSample;
assert.equal(qa.n, 100);
const groups = Object.values(qa.byCategory);
assert.equal(
  groups.reduce((n, g) => n + g.n, 0),
  qa.n,
);
for (const arm of ['dsh', 'mem0']) {
  const average = groups.reduce((n, g) => n + g.n * g[arm], 0) / qa.n;
  assert(Math.abs(average - qa.f1[arm]) < 1e-6);
}
for (const report of [lo, lm]) {
  assert.equal(report.sha256.libJsLf, upstream.systems.dsh);
  assert.equal(report.mem0ai, upstream.systems.mem0);
}
assert.equal(user.n, 419);
assert.equal(zh.overall.questions, 8593);
assert.equal(turns.n, 1527);
assert.equal(sessions.n, 470);
for (const arm of ['dsh', 'mem0']) {
  for (const key of ['any', 'all']) {
    const raw = upstream.longmemSessionAtTwo.allAnswerSessions[key][arm];
    assert.equal(Math.round(raw * sessions.n), sessions[arm][key]);
  }
  assert.equal(lm.markedUserTurnAtTwo[arm].any, Math.round(user['turnAny@2'][arm] * user.n));
}
const rows = [
  ...['第一条命中参考记忆', '前两条命中参考记忆'].map((label, i) => {
    const hit = imported.overall['hit_at_' + (i + 1)];
    return ['PerLTQA · 显式导入', label, imported.overall.questions, hit.candidate, hit.mem0];
  }),
  ['LongMemEval-S', '两条内找全相关会话', sessions.n, sessions.dsh.all, sessions.mem0.all],
  ['LongMemEval-S', '两条内找到任一相关会话', sessions.n, sessions.dsh.any, sessions.mem0.any],
  ['LoCoMo', '找到任一标注原话', turns.n, turns.dsh.any, turns.mem0.any],
];
const mint = '#56e1bf',
  lilac = '#adafff';
const parts = [
  `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="536" viewBox="0 0 960 536" role="img" aria-labelledby="title desc">
<title id="title">公开题集 · 证据检索</title>
<desc id="desc">MindMem RC37 和 Mem0 OSS 3.3.1 在相同检索预算下的命中率。所有横条从零开始。</desc>
<rect width="960" height="536" rx="24" fill="#0d1a2b"/>
<g font-family="Inter, Segoe UI, -apple-system, BlinkMacSystemFont, Microsoft YaHei, PingFang SC, Noto Sans CJK SC, sans-serif" fill="#f3f7ff">
<g transform="translate(32 25)" stroke="${mint}" stroke-width="2.6" fill="none" stroke-linejoin="round" stroke-linecap="round">
<path d="M1 10 20 1l19 9-19 9z" fill="#16443f"/><path d="M1 18l19 9 19-9M1 26l19 9 19-9"/>
</g>
<text x="87" y="52" font-size="26" font-weight="700">证据检索</text>
<text x="214" y="51" font-size="16" fill="#b4c2d9" letter-spacing="2">RETRIEVAL</text>
<circle cx="547" cy="43" r="6" fill="${mint}"/><text x="563" y="50" font-size="19" font-weight="600">MindMem RC37</text>
<circle cx="744" cy="43" r="6" fill="${lilac}"/><text x="760" y="50" font-size="19" font-weight="600">Mem0 OSS 3.3.1</text>`,
];
for (const [i, [label, method, n, plugin, mem0]] of rows.entries()) {
  const y = 80 + i * 88;
  parts.push(`<g transform="translate(0 ${y})">
<path d="M32 0H928" stroke="#25374b"/>
<text x="32" y="36" font-weight="600" font-size="21">${label}</text>
<text x="32" y="62" fill="#bdcbe0" font-size="17">${method} · ${n.toLocaleString('en-US')} 题</text>`);
  for (const [j, count] of [plugin, mem0].entries()) {
    assert(Number.isInteger(count) && count >= 0 && count <= n);
    const color = j === 0 ? mint : lilac;
    parts.push(`<g transform="translate(366 ${24 + j * 26})">
<rect width="459" height="13" rx="6.5" fill="#23354a"/>
<rect width="${((count * 459) / n).toFixed(2)}" height="13" rx="6.5" fill="${color}"/>
<text x="562" y="13" fill="${color}" text-anchor="end" font-size="20" font-weight="600" style="font-variant-numeric:tabular-nums">${((100 * count) / n).toFixed(2)}%</text>
</g>`);
  }
  parts.push('</g>');
}
parts.push('</g>', '</svg>', '');
const svg = parts.join('\n');
const target = '../../docs/benchmarks-rc37.svg';
if (process.argv.includes('--write')) writeFileSync(file(target), svg);
else assert.equal(read(target), svg, 'refresh with --write');
console.log('RC37 retrieval figure and cross-checks OK');
