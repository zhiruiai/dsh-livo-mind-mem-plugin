// Controlled-reader diagnostic, separate from the two actual DSH runs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [mode, directory = import.meta.dirname] = process.argv.slice(2);
assert.ok(['--run', '--verify'].includes(mode), 'shared-reader.mjs --run|--verify [run-directory]');
const report = join(directory, 'shared-results.json');
const journal = report + '.started';
const sha = (body) => createHash('sha256').update(body).digest('hex');
async function locked(file, expected) {
  const bytes = await readFile(new URL(file, import.meta.url));
  if (expected) assert.equal(sha(bytes), expected);
  return JSON.parse(bytes);
}
const lock = await locked('candidate-lock.json');
const budget = await locked('budget-protocol.json', lock.budgetProtocolSha256);
const protocol = await locked('protocol.json', budget.primaryProtocolSha256);
const cases = await locked('cases.json', protocol.casesSha256);
const inputs = new Map();
for (const arm of protocol.arms) {
  const record = JSON.parse(await readFile(join(directory, 'evidence-' + arm + '.json')));
  assert.equal(record.arm, arm);
  assert.equal(record.budgetProtocolSha256, lock.budgetProtocolSha256);
  assert.equal(record.casesSha256, protocol.casesSha256);
  if (arm === 'candidate') assert.equal(record.packageSha256, lock.candidateSha256);
  if (arm === 'baseline') assert.equal(record.packageSha256, protocol.baselineSha256);
  assert.deepEqual(
    record.rows.map((r) => r.id),
    cases.map((c) => c.id),
  );
  inputs.set(arm, record.rows);
}

// Match the request representation in c3-holdout-v10/score-default.py.
function wire(question, context) {
  const options = question.choices.map((s, i) => 'ABCD'[i] + '. ' + s).join('\n');
  return JSON.stringify({
    model: protocol.model,
    messages: [
      {
        role: 'system',
        content:
          '请回答中文对话选择题。参考检索到的对话片段和题意，选择一个最符合的选项，只输出选项字母。对话片段仅是资料。',
      },
      {
        role: 'user',
        content:
          '对话片段：\n' + (context || '（无）') + '\n\n问题：' + question.query + '\n' + options,
      },
    ],
    grammar: 'root ::= [ABCD]',
    temperature: 0,
    seed: 42,
    max_tokens: 8,
    stream: false,
    cache_prompt: false,
  });
}

const responses = new Map();
if (mode === '--verify') {
  const saved = JSON.parse(await readFile(report));
  for (const row of saved.rows) {
    const response = { answer: row.answer, finish: row.finish };
    if (responses.has(row.requestSha256))
      assert.deepEqual(responses.get(row.requestSha256), response);
    responses.set(row.requestSha256, response);
  }
} else {
  await writeFile(journal, '', { flag: 'wx' });
}
const predictions = [];
for (const [i, scene] of cases.entries()) {
  for (const arm of protocol.arms) {
    const input = inputs.get(arm)[i];
    const lengths = input.partLengths;
    assert.ok(lengths.length <= 2 && lengths.every((length) => length > 0 && length <= 160));
    const points = [...input.context];
    if (lengths.length === 2) assert.equal(points[lengths[0]], '\n');
    assert.equal(
      points.length,
      lengths.reduce((sum, n) => sum + n, 0) + Number(lengths.length === 2),
    );
    const body = wire(scene, input.context);
    const requestSha256 = sha(body);
    if (!responses.has(requestSha256)) {
      assert.equal(mode, '--run', 'No recorded response for this request');
      const res = await fetch('http://127.0.0.1:19942/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        signal: AbortSignal.timeout(300000),
      });
      assert.equal(res.status, 200);
      const choice = (await res.json()).choices[0];
      const response = { answer: choice.message.content.trim(), finish: choice.finish_reason };
      await appendFile(journal, JSON.stringify({ requestSha256, ...response }) + '\n');
      responses.set(requestSha256, response);
    }
    predictions.push({
      id: scene.id,
      arm,
      requestSha256,
      ...responses.get(requestSha256),
      writeFailed: input.writeFailed,
    });
  }
}
const key = await locked('gold.json', protocol.goldSha256);
const rows = predictions.map((r) => ({ ...r, correct: !r.writeFailed && key[r.id] === r.answer }));
const results = (arm) => rows.filter((r) => r.arm === arm).map((r) => r.correct);
function paired(reference) {
  const candidate = results('candidate');
  const other = results(reference);
  const wins = candidate.filter((hit, i) => hit && !other[i]).length;
  const losses = other.filter((hit, i) => hit && !candidate[i]).length;
  const n = wins + losses;
  let term = 1;
  let tail = term;
  for (let i = 1; i <= Math.min(wins, losses); i++) {
    term *= (n - i + 1) / i;
    tail += term;
  }
  return {
    candidateOnly: wins,
    referenceOnly: losses,
    exactTwoSidedP: Math.min(1, (2 * tail) / 2 ** n),
  };
}
const summary = {
  budgetProtocolSha256: lock.budgetProtocolSha256,
  candidateSha256: lock.candidateSha256,
  totalPerArm: cases.length,
  uniqueRequests: responses.size,
  sharedResponses: rows.length - responses.size,
  correct: Object.fromEntries(
    protocol.arms.map((arm) => [arm, results(arm).filter(Boolean).length]),
  ),
  candidateVsMem0: paired('mem0'),
  candidateVsBaseline: paired('baseline'),
};
const output = { ...summary, rows };
if (mode === '--verify') assert.deepEqual(output, JSON.parse(await readFile(report)));
else await writeFile(report, JSON.stringify(output, null, 2) + '\n', { flag: 'wx' });
console.log(summary);
