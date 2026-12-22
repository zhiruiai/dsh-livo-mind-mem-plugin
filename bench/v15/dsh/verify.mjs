// Verify the published first answers locally with Node.js 24. No model calls.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { score } from './score.mjs';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const sha = (s) => createHash('sha256').update(s).digest('hex');
const hash = (x) => sha(JSON.stringify(x, null, 2) + '\n');
const data = JSON.parse(read('interference.json'));
const { cases, protocol, stats } = data;
assert.equal(hash(data), 'd2827cea0618ec2701fd83a57b1ef42e08af12be789526d8f6cdab8d73ec3248');
assert.equal(data.archiveSha256, 'df48d7a577e8d60cb54cf2f9257c6d4b95f050e32bc1ffaccde8265ac7f5b4ff');
assert.equal(hash(protocol), '2d8be871a4ab8c5e7abe6fe6c3a29fd5237d37ef18bf79e08df06be14b0d6b9e');
assert.equal(data.protocolSha256, hash(protocol));
assert.equal(sha(read('score.mjs').replaceAll('\r\n', '\n')), protocol.fingerprints['public/score.mjs']);
assert.equal(hash(cases.map(({ id, category, text, query }) => ({ id, category, text, query }))), protocol.casesSha256);
assert.equal(hash(Object.fromEntries(cases.map((r) => [r.id, r.gold]))), protocol.goldSha256);
assert.equal(hash(cases.map(({ candidate, ...row }) => row)), 'c9e974825b6a084c81f766c51886d56dfe28ef0911e40355c081f153bee0a7ba');
assert.equal(data.baselineSha256, 'c9e974825b6a084c81f766c51886d56dfe28ef0911e40355c081f153bee0a7ba');
assert.equal(data.sessions, 56);
assert.equal(cases.length, 8);
assert.equal(new Set(cases.map((r) => r.id)).size, 8);
const categories = ['people', 'time', 'quantity', 'abstention'];
for (const category of categories) assert.equal(cases.filter((r) => r.category === category).length, 2);
for (const {id,text,gold} of cases) {
  const positions=gold.relevantPositions;
  assert.equal(new Set(text).size,4);
  assert(positions.length===2 && new Set(positions).size===2 && positions.every(i=>[1,2,3,4].includes(i)));
  const hashes=text.map(s=>sha(protocol.shuffle.seed+id+s));
  assert.deepEqual([...hashes].sort(),hashes);
}
if(data.recovery){
  const a=data.recovery;
  assert.equal(a.initialRawTurns+a.continuedRawTurns,cases.length);
  assert.equal(a.firstExtractorTransportErrors,1);
  assert.equal(a.firstExtractorResponses,0);
  assert.equal(a.firstExtractorConfirmedWrites,0);
  assert.equal(a.firstExtractorPartialSnapshots,0);
  assert.equal(cases[a.initialRawTurns-1].id,a.stoppedOn);
  assert.equal(cases[a.initialRawTurns-1].raw.status,'max-tokens');
}
const groups = ['raw', 'infer', 'candidate'];
const exact = {};
const hits = {};
const known = {};

for (const key of groups) {
  const m = stats[key];
  assert.equal(m.reader.calls, Object.values(m.finish).reduce((a, b) => a + b));
  assert.equal(m.reader.calls, Object.values(m.caps).reduce((a, b) => a + b));
  for (const limits of Object.keys(m.caps)) {
    const [requested, actual] = limits.split('->');
    assert.equal(+actual, Math.min(512, requested === 'default' ? 512 : +requested));
  }
  for (const field of ['non200','reasoning']) assert.equal(m[field], 0);
  assert.equal(m.modelReplies, cases.filter((r) => r[key].model).length);
  const checks = cases.map((r) => {
    assert.equal(r.text.length, 4);
    assert(score(r, r.gold.answer).ok && !score(r, '').ok);
    const row = r[key];
    assert(typeof row.answer === 'string' && typeof row.evidence === 'string' && typeof row.model === 'boolean');
    assert(typeof row.status==='string' && (row.status!=='completed'||row.answer.trim()));
    if (key === 'candidate') {
      assert(row.writeReplies.length === 4 && row.writeStatus.length===4);
      assert(row.writeReplies.every((s,i) => row.writeStatus[i]!=='completed'||s.trim()));
    } else {
      assert.equal(row.finish,row.status==='max-tokens'?'length':'stop');
      assert.equal(row.writes.length, 4);
      assert([0, 1, 2, 3, 4].includes(row.retrieved));
      assert(row.retrieved ? row.evidence.startsWith('相关历史记录：\n') : !row.evidence);
      if (key === 'raw') assert(row.finishes.length === 0 && row.writes.every((n) => n > 0));
      if (key === 'infer') assert(row.finishes.length >= 4 && row.finishes.every((s) => s === 'stop'));
    }
    const available = row.status==='completed' && (row.writeStatus??[]).every(status=>status==='completed');
    const result = available ? score(r, row.answer) : {ok:null,last:null};
    assert.equal(result.ok, row.ok, r.id + ' ' + key);
    assert.equal(result.last, row.conclusion);
    return result;
  });
  if (key !== 'candidate') {
    assert.equal(m.reader.calls, cases.length);
    assert.equal(m.finish.length??0,cases.filter(r=>r[key].status==='max-tokens').length);
    const a = m.mem0;
    const writes = cases.flatMap((r) => r[key].writes);
    assert.equal(a.writes, writes.length);
    assert.equal(a.returned, writes.reduce((x, y) => x + y));
    assert.equal(a.emptyWrites, writes.filter((n) => !n).length);
    assert.equal(a.searches, cases.length);
    assert.equal(a.retrieved, cases.reduce((x, r) => x + r[key].retrieved, 0));
    assert.equal(a.emptySearches, cases.filter((r) => !r[key].retrieved).length);
    assert.equal(a.extractor.calls, cases.flatMap((r) => r[key].finishes).length);
    for (const field of ['sdkFailures', 'non200', 'truncations']) assert.equal(a[field], 0);
  }
  exact[key] = checks.map((r) => r.ok);
  const valid=checks.filter(c=>c.ok!==null).length;
  assert.equal(data.available[key],valid);
  assert.equal(m.hostFailures,cases.length-valid);
  const breakdown = Object.fromEntries(categories.map((cat) => [
    cat, cases.filter((r, i) => r.category === cat && exact[key][i]).length,
  ]));
  hits[key] = exact[key].filter(Boolean).length;
  known[key] = hits[key] - breakdown.abstention;
  assert.equal(hits[key], data.correct[key]);
  assert.equal(known[key], data.answerable[key]);
  console.log(key, { available:valid, total:cases.length, conclusions: hits[key], answerable: known[key], ...breakdown });
}
const common=cases.filter(r=>groups.every(k=>r[k].ok!==null));
assert.deepEqual(common.map(r=>r.id),data.common);
for(const rows of [common,common.filter(r=>r.category!=='abstention')]){
  console.log('three-way common',rows.length,Object.fromEntries(groups.map(k=>[k,rows.filter(r=>r[k].ok).length])));
}

function compare(reference, answerableOnly) {
  let wins = 0, losses = 0, comparable = 0, candidate = 0, baseline = 0;
  for (const [i, row] of cases.entries()) {
    if (answerableOnly && row.category === 'abstention') continue;
    if (exact.candidate[i]===null||exact[reference][i]===null) continue;
    comparable++;
    candidate+=Number(exact.candidate[i]);
    baseline+=Number(exact[reference][i]);
    if (exact.candidate[i] && !exact[reference][i]) wins++;
    if (exact[reference][i] && !exact.candidate[i]) losses++;
  }
  let sum = 1, term = 1;
  const n = wins + losses;
  for (let k = 1; k <= Math.min(wins, losses); k++) {
    term *= (n + 1 - k) / k;
    sum += term;
  }
  return { comparable, candidate, baseline, wins, losses, p: Math.min(1, 2 * sum / 2 ** n) };
}
for (const reference of ['raw', 'infer']) {
  console.log('candidate vs', reference, {
    overall: compare(reference, false),
    answerable: compare(reference, true),
  });
}
