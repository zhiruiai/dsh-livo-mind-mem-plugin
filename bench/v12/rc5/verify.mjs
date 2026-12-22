// Local answer and scoring audit. Node.js 24, no dependencies or model calls.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const digestOf = (v) => createHash('sha256').update(v).digest('hex');
const hash = (v) => digestOf(JSON.stringify(v, null, 2) + '\n');
const expected = {
  new: [24, 2, 'b673b8de6f63b9a42ca11a634e285dbc965e105dd56a3b3df8e6ca1a71dacf35'],
  changes: [8, 3, 'b14c1026b9570a7236691a4f7b3a2324e074c97ac7cf34f12cc77a9534354b48'],
  'old-new': [24, 2, '28b3470c9ba2f77305b71b96c066b5d8ad01af9a76a444e9cdcc506c06f96890'],
  'old-replay': [16, 2, 'c4c9b23699e61180532869601e7d29fff5c245a804866cab1f27fe0d6555b08c'],
  'old-changes': [8, 3, '0ae766566188ca4f7f57339fb0747b7ec9ea073120d5d0b1bee5e4793ba73d08'],
};
const baseline = {
  new: '72328145a675671be6ef1e3d1357c41ac348606b30cf68f5750942388cd0386d',
  changes: 'daf736e4b4344dde05fea3d440ad012628660cef99d20a6fd4cc52c02659c95f',
  'old-new': '30c98331a3221317bfaf4d64b03efc391f110546ae949da103081c4ebc33beb1',
  'old-replay': '7602ed57b4e08c15e721795da2877cfc039a4ebe52fff9d2eadc33063fb02a31',
  'old-changes': '102d1ab2d29d72e2bed865b26e5a98c8d7975550519b02842c26ae8d2fa0aa4c',
};
const outputs = {
  new: '84aba2a1a6c93f218966ffb6cc2a773c357d5327274ffe4c225067da092ff565',
  changes: '6c96bf2bf2f661d34f4801aaf23a221e1e037660e94af3e48b7de5184ec64350',
  'old-new': '8364875894d04c00b4597fb5e61147a1796627017c00ec22431e28f46c3f4af7',
  'old-replay': '565c98cf7acbe1af61a1dbe52b4482d8ff1033bb342648dcc4a6fd8a10655c44',
  'old-changes': 'c0d0d459a090b11abcb529552365072d1842526a46f5345a5d037a1405ab47a7',
};
for (const [label, [n, writes, digest]] of Object.entries(expected)) {
  const data = JSON.parse(readFileSync(new URL(label + '.json', import.meta.url)));
  const { cases, protocol, correct } = data;
  assert.equal(data.label, label);
  assert.equal(cases.length, n);
  assert.equal(new Set(cases.map((r) => r.id)).size, n);
  assert(cases.every((r) => r.text.length === writes));
  assert.equal(hash(protocol), digest);
  assert.equal(hash(cases.map((row) => row.candidate)), outputs[label]);
  assert.equal(hash(cases.map(({ candidate, ...row }) => row)), baseline[label]);
  assert.equal(data.protocolSha256, digest);
  assert.equal(
    hash(cases.map(({ id, category, text, query }) => ({ id, category, text, query }))),
    protocol.casesSha256,
  );
  assert.equal(
    hash(Object.fromEntries(cases.map(({ id, gold }) => [id, gold]))),
    protocol.goldSha256,
  );
  const reference = ['raw', 'rc4', 'infer'];
  assert.equal(
    data.archiveSha256.rc4,
    '4725640326c1de4647c2c07bb5b24c63c2704099b7a1db8786f4df66b6c0c8ca',
  );
  assert.equal(
    data.archiveSha256.candidate,
    '47076ec679875afaf13617ebdb463135aaeb334a152d6884b83016fc09459673',
  );
  assert.equal(data.sessions, n * (2 * writes + reference.length + 1));
  assert.equal(
    data.mem0.infer.systemPromptSha256,
    'f7601d55bea65c561206224f3237689c63c06a5aafee54f415e764b0de6bff7e',
  );
  const hits = {};
  for (const key of [...reference, 'candidate']) {
    hits[key] = cases.map((r) => {
      const pattern = new RegExp('^(?:' + r.gold.pattern + ')$', 'u');
      assert(pattern.test(r.gold.answer) && !pattern.test(''));
      const value = r[key];
      assert(value.answer.trim() && typeof value.model === 'boolean');
      const ok = pattern.test(value.answer.trim());
      assert.equal(ok, value.ok, r.id + ' ' + key);
      if (key === 'raw' || key === 'infer') {
        assert.equal(value.writes.length, writes);
        assert(value.writes.every((v) => Number.isSafeInteger(v) && v >= 0));
        assert([0, 1, 2].includes(value.retrieved));
        assert(value.retrieved ? value.evidence.startsWith('相关历史记录：\n') : !value.evidence);
        if (key === 'raw') assert(value.requests === 0 && value.writes.every((n) => n > 0));
        else
          assert(
            value.requests >= writes &&
              value.finishes.length === value.requests &&
              value.finishes.every((x) => x === 'stop'),
          );
      } else
        assert(value.writeReplies.length === writes && value.writeReplies.every((a) => a.trim()));
      return ok;
    });
    assert.equal(hits[key].filter(Boolean).length, correct[key]);
    if (data.mem0[key]) {
      const add = cases.flatMap((r) => r[key].writes);
      const counts = data.mem0[key];
      assert.equal(counts.writes, add.length);
      assert.equal(
        counts.addResults,
        add.reduce((a, b) => a + b, 0),
      );
      assert.equal(counts.emptyWrites, add.filter((n) => !n).length);
      assert.equal(counts.searches, n);
      assert.equal(
        counts.retrieved,
        cases.reduce((a, r) => a + r[key].retrieved, 0),
      );
      assert.equal(counts.emptySearches, cases.filter((r) => !r[key].retrieved).length);
      assert.equal(
        counts.llmCalls,
        cases.reduce((a, r) => a + r[key].requests, 0),
      );
      for (const k of ['failed', 'httpErrors', 'truncated']) assert.equal(counts[k], 0);
    }
  }
  console.log(label, n, correct);
  const decline = cases.find((r) => r.category === 'abstention').gold.pattern;
  const known = cases.filter((r) => r.category !== 'abstention');
  const unknown = cases.filter((r) => r.category === 'abstention');
  for (const key of [...reference, 'candidate']) {
    const missing = known.filter((r) => new RegExp(decline, 'u').test(r[key].answer.trim()));
    console.log(key, {
      knownCorrect: known.filter((r) => r[key].ok).length + '/' + known.length,
      unknownCorrect: unknown.filter((r) => r[key].ok).length + '/' + unknown.length,
      falseDeclines: missing.length,
      modelMarker: cases.filter((r) => r[key].model).length,
    });
  }
  for (const key of reference) {
    const wins = hits.candidate.filter((v, i) => v && !hits[key][i]).length;
    const losses = hits[key].filter((v, i) => v && !hits.candidate[i]).length;
    const count = wins + losses;
    let sum = 1,
      term = 1;
    for (let i = 1; i <= Math.min(wins, losses); i++) {
      term *= (count + 1 - i) / i;
      sum += term;
    }
    console.log('candidate vs ' + key, { wins, losses, p: Math.min(1, (2 * sum) / 2 ** count) });
  }
}
