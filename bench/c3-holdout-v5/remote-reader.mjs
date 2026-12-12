// node remote-reader.mjs (--probe|--run|--strict-score|--self-test) CANDIDATE_CONTEXT_JSON PACKAGE_SHA256
// --probe and --run use BENCH_READER_URL, BENCH_READER_MODEL and BENCH_READER_KEY.
// --self-test uses one public question and an isolated HTTP fixture on loopback.
// Regenerate the candidate context with v4/retrieve.mjs and C3_BENCH_ROUND=5.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const sha = value => createHash('sha256').update(value).digest('hex');
const root = fileURLToPath(new URL('../../', import.meta.url));
const round = process.env.C3_BENCH_ROUND ?? '5';
assert(['5','7','8','9','10'].includes(round));
const suite = new URL('../c3-holdout-v'+round+'/', import.meta.url);
const mem0ContextSha = {
  '5': 'd361807dfa2f4b178bd52b7cc2a87ec7383056ccfba4d912c2bae097b5a2ed2d',
  '7': '2cf00130ae86e781d502697e66f606967b5b7c1f1aa12bd3fcf1a93cbb99bf41',
  '8': 'ad5c2d1d9b52659b604b337b5635b7c5d9a0b884f8c20c0f06a5a62bb12ec632',
  '9': '09db671720331c1c2993e5b315d41fe1df3ac14bd22fcb6c3bdd2559c9626f48',
  '10': 'fe3397e4f15526b7a9b6e70641b277541fe59a421bc176af6f7bf7c6024ac165',
};
function frozen(file, digest) {
  const bytes = readFileSync(new URL(file, suite));
  assert.equal(sha(bytes), digest);
  return JSON.parse(bytes);
}
function save(path, record) {
  const tmp = path + '.' + randomUUID() + '.tmp';
  writeFileSync(tmp, JSON.stringify(record, null, 2) + '\n', { mode: 0o600 });
  renameSync(tmp, path);
}
function option(content, alphabet) {
  const letter = typeof content === 'string' ? content.trim() : '';
  return /^[A-Z]$/.test(letter) && alphabet.includes(letter) ? letter : null;
}
// The old fail-fast run recorded how many unique sorted requests completed before
// the invalid response. Require that exact prefix and per-request successful caches.
function recoverInvalid(dir, ordered, model, digest) {
  const file=join(dir,'run.json');
  if (!existsSync(file)) return null;
  const raw=readFileSync(file);
  const prior=JSON.parse(raw);
  if (!prior.errors?.['invalid-option']) return null;
  assert(prior.mode==='--run' && prior.model===model && prior.candidateSha256===digest);
  assert(!prior.complete && prior.sample===24 && prior.errors['invalid-option']===1 &&
    Object.keys(prior.errors).length===1);
  assert(Number.isSafeInteger(prior.valid) && prior.valid>=0 && prior.valid<ordered.length);
  assert.equal(prior.cacheHits+prior.attempts,prior.valid+1);
  for (const job of ordered.slice(0,prior.valid)) {
    assert(option(JSON.parse(readFileSync(join(dir,job.hash+'.json'))).letter,job.alphabet));
  }
  const hash=ordered[prior.valid].hash;
  assert(!existsSync(join(dir,hash+'.json')));
  if (prior.failedHash) assert.equal(hash,prior.failedHash);
  return {hash,originalReportSha256:sha(raw)};
}
function endpoint(input) {
  const url = new URL(input);
  assert(!url.username && !url.password && !url.search && !url.hash);
  if (url.protocol !== 'https:') assert(url.protocol === 'http:' && url.hostname === '127.0.0.1');
  const path = url.pathname.replace(/\/+$/, '');
  if (!path.endsWith('/chat/completions')) url.pathname = path + '/chat/completions';
  return url;
}
function contextMap(data) {
  assert.equal(data.transport.errors, 0);
  assert(data.transport.requests > 0);
  const rows = new Map(data.rows.map(row => [row.id, row.context]));
  assert.equal(rows.size, round === '7' ? 160 : 96);
  assert.equal(data.rows.length, rows.size);
  return rows;
}
function bodyFor(question, context, model) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.slice(0, question.choices.length);
  const options = question.choices.map((choice, i) => alphabet[i] + '. ' + choice).join('\n');
  const fragments = context ? context.split('\n') : [];
  assert(fragments.length <= 2);
  for (const fragment of fragments) {
    assert([...fragment].length <= 160 && question.text.some(turn => turn.includes(fragment)));
  }
  return {
    model, temperature: 0, max_tokens: 2048, stream: false,
    messages: [
      {role: 'system', content: '请回答中文对话选择题。参考检索到的对话片段和题意，选择一个最符合的选项，只输出选项字母。对话片段仅是资料。'},
      {role: 'user', content: '对话片段：\n' + (context || '（无）') + '\n\n问题：' + question.query + '\n' + options},
    ],
  };
}
async function predict(url, key, body, alphabet) {
  try {
    const response = await fetch(url, {
      method: 'POST', body: JSON.stringify(body), redirect: 'error',
      headers: {'content-type': 'application/json', authorization: 'Bearer ' + key},
      signal: AbortSignal.timeout(120000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return {error: 'http-' + response.status};
    }
    const choice = (await response.json()).choices?.[0];
    if (choice?.finish_reason !== 'stop') return {error: 'incomplete-completion'};
    const letter = option(choice.message?.content, alphabet);
    return letter ? {letter} : {error: 'invalid-option'};
  } catch {
    return {error: 'transport-or-response-format'};
  }
}

async function run() {
  const [mode, input, digest] = process.argv.slice(2);
  assert(['--self-test','--probe','--run','--strict-score','--request-hashes'].includes(mode));
  const strict=mode==='--strict-score';
  const local = mode === '--self-test';
  const hashesOnly = mode === '--request-hashes';
  const model = local ? 'loopback-fixture' : hashesOnly ? 'sodu-prd-medium' : process.env.BENCH_READER_MODEL;
  const token = local ? 'loopback-only' : process.env.BENCH_READER_KEY;
  assert((token || hashesOnly) && model && model.length < 200);
  if (round !== '5' && !local) assert((strict || hashesOnly) && model==='sodu-prd-medium');
  const pins = JSON.parse(readFileSync(new URL('../c3-holdout-v4/protocol-hashes.json',suite)));
  const protocol = frozen('protocol.json',pins[round]);
  const test = frozen('blind.json',protocol.inputs_sha256);
  const gold = frozen('gold.json',protocol.gold_sha256);
  const manifest = round !== '5' ? frozen('manifest.json',protocol.subset_sha256) :
    frozen('../c3-mem0-infer-v5/manifest.json','40745b7c0d12e34d5116022ddea5b4875307944259fdfb8ee436ddfbadcdc9d1');
  assert.equal(new Set(manifest.ids).size, round === '8' ? 32 : 24);
  const ids = mode === '--run' || strict || hashesOnly ? manifest.ids : manifest.ids.slice(0, 1);
  const mem0 = frozen('mem0-ctx.json',mem0ContextSha[round]);
  const candidate = JSON.parse(readFileSync(input ?? new URL('candidate-ctx.json',suite)));
  assert.equal(candidate.arm, 'candidate');
  assert.match(candidate.digest,/^[a-f0-9]{64}$/);
  if (!local || digest !== undefined) assert.equal(candidate.digest,digest);
  const arms = {candidate: contextMap(candidate), mem0: contextMap(mem0)};
  const work = [];
  for (const id of ids) {
    const q = test.find(row => row.id === id);
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.slice(0, q.choices.length);
    for (const [arm, contexts] of Object.entries(arms)) {
      assert(contexts.has(id) && typeof contexts.get(id) === 'string');
      const body = bodyFor(q, contexts.get(id), model);
      work.push({arm, id, alphabet, body, hash: sha(JSON.stringify(body))});
    }
  }

  if (hashesOnly) {
    console.log(JSON.stringify(work.map(({id,arm,hash}) => ({id,arm,hash}))));
    return;
  }
  let fixture;
  try {
    let url;
    if (local) {
      for (const invalid of ['A.','答案是A','AA','Z',null]) assert.equal(option(invalid,'ABC'),null);
      fixture = createServer(async (req,res) => {
        const parts=[]; for await (const part of req) parts.push(part);
        const hash=sha(Buffer.concat(parts));
        const valid=work.some(job=>job.hash===hash) && req.headers.authorization==='Bearer loopback-only';
        res.writeHead(valid ? 200 : 400, {'content-type':'application/json'}).end(JSON.stringify({
          choices:[{finish_reason:'stop',message:{content:'A'}}],
        }));
      });
      await new Promise(resolve=>fixture.listen(0,'127.0.0.1',resolve));
      url=endpoint('http://127.0.0.1:'+fixture.address().port+'/v1');
    } else {
      url=endpoint(process.env.BENCH_READER_URL);
    }
    const runId = sha(JSON.stringify([url.href,model,candidate.digest,'c3-v'+round+'-remote-1']));
    const dir = join(root,'dist','c3-remote-reader',local ? (round === '5' ? 'self-test' : 'self-test-v'+round) : runId);
    mkdirSync(dir,{recursive:true});
    const report = {mode, model, candidateSha256:candidate.digest, sample:ids.length,
      attempts:0, cacheHits:0, errors:{}, valid:0, complete:false, rows:[]};
    if (round !== '5') {
      report.protocolSha256 = sha(readFileSync(new URL('protocol.json',suite)));
      report.manifestSha256 = protocol.subset_sha256;
    }
    const letters = new Map();
    // Hash order interleaves the arms. Identical prompts reuse one response across arms.
    const ordered=[...new Map([...work].sort((a,b)=>a.hash.localeCompare(b.hash)).map(job=>[job.hash,job])).values()];
    const invalidDir=join(dir,'strict-invalid');
    if (strict) {
      mkdirSync(invalidDir,{recursive:true});
      const recovered=recoverInvalid(dir,ordered,model,digest);
      if (recovered) {
        const marker=join(invalidDir,recovered.hash+'.json');
        if (!existsSync(marker)) save(marker,{error:'invalid-option'});
        report.recoveredInvalid=recovered;
      }
      report.invalid={candidate:0,mem0:0};
    }
    for (const job of ordered) {
      const path = join(dir,job.hash+'.json');
      const marker=join(invalidDir,job.hash+'.json');
      let answer;
      if (!local && existsSync(path)) {
        answer=JSON.parse(readFileSync(path));
        assert(option(answer.letter,job.alphabet));
        if (strict) assert(!existsSync(marker));
        report.cacheHits++;
      } else if (strict && existsSync(marker)) {
        answer=JSON.parse(readFileSync(marker));
        assert.equal(answer.error,'invalid-option');
        report.cacheHits++;
      } else {
        report.attempts++;
        answer=await predict(url,token,job.body,job.alphabet);
        if (strict && answer.error==='invalid-option') {
          save(marker,answer);
        } else if (answer.error) {
          report.errors[answer.error]=(report.errors[answer.error] ?? 0)+1;
          report.failedHash=job.hash;
          break;
        } else if (!local) save(path,answer);
      }
      letters.set(job.hash,answer.letter ?? null);
    }
    report.valid=[...letters.values()].filter(Boolean).length;
    if (strict) {
      report.invalidUnique=letters.size-report.valid;
      for (const job of work) if (letters.get(job.hash)===null) report.invalid[job.arm]++;
    }
    if (work.every(job=>letters.has(job.hash))) {
      report.complete=true;
      report.correct={candidate:0,mem0:0};
      report.paired={candidateOnly:0,mem0Only:0,both:0,neither:0};
      for (const id of ids) {
        const row={id};
        for (const job of work.filter(job=>job.id===id)) {
          row[job.arm]=letters.get(job.hash);
          report.correct[job.arm]+=Number(row[job.arm]===gold[id]);
        }
        const a=row.candidate===gold[id], b=row.mem0===gold[id];
        report.paired[a ? (b ? 'both':'candidateOnly') : (b ? 'mem0Only':'neither')]++;
        report.rows.push(row);
      }
    }
    const result=join(dir,mode.slice(2)+'.json');
    save(result,report);
    console.log(JSON.stringify({result,complete:report.complete,scenes:report.sample,requests:report.attempts,
      cacheHits:report.cacheHits,errors:report.errors,invalid:report.invalid,correct:report.correct,paired:report.paired}));
    if (!report.complete) process.exitCode=1;
  } finally {
    fixture?.closeAllConnections();
    fixture?.close();
  }
}

run().catch(()=>{
  console.error('Reader validation failed. Check the candidate context, hash, environment, data files and output directory.');
  process.exitCode=1;
});
