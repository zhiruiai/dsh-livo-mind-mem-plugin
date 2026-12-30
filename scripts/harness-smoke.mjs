// Boots real headless DSH processes. Only the Messages API is a fixture;
// it lets us inspect the exact requests without a key or a paid model call.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { modelFixture } from './dual-fixture.mjs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { findDsh } from './dsh-cli.mjs';

const run = promisify(execFile);
const project = fileURLToPath(new URL('../', import.meta.url));

const dsh = await findDsh();
const root = await mkdtemp(join(tmpdir(), 'mind-mem-host-'));
const workspace = join(root, 'workspace');
await mkdir(workspace);
const secret = 'juniper-94-orchid';
const statement = 'My rehearsal label is ' + secret + '.';
const query = 'Which label did we agree on for the rehearsal?';
const zhQuery = '我的标记色是什么？';
const ruleQuery = '试镜原片现在可以分享吗？';
let localizedEvidence = false;
let ruleReaderRequests = 0;
let writeRouted = false;
let selectionRouted = false;
let evidenceInFinalRequest = false;

function fixtureAnswer(body) {
  const raw = JSON.stringify(body.messages);
  const system = JSON.stringify(body.system ?? '');
  const isPlanner = system.includes('You select long-term memory') || system.includes('你为对话助手选择长期记忆');
  if (isPlanner) {
    if (raw.includes(zhQuery)) return JSON.stringify({facts:[],keys:['标记色'],use:'explicit',intent:''});
    if (raw.includes(statement)) {
      writeRouted = true;
      return JSON.stringify({facts:[{key:'rehearsal label',value:secret,cue:'rehearsal',kind:'fact',mode:'explicit'}],
        keys:[],use:'skip',intent:''});
    }
    if (raw.includes(query) && raw.includes(secret)) selectionRouted = true;
    return JSON.stringify({facts:[],keys:['rehearsal label'],use:'explicit',intent:'Answer the question.'});
  }
  if (raw.includes(query) && raw.includes('Long-term memory data') && raw.includes(secret)) {
    evidenceInFinalRequest = true;
  }
  // DSH also sends the human question serialized inside a title-generation
  // request. Only the reader sees the actual question as its own text block.
  const texts = body.messages.flatMap(m => typeof m.content === 'string' ? [m.content] :
    m.content.filter(b => b.type === 'text').map(b => b.text));
  if (texts.some(t=>t.trim()===ruleQuery)) ruleReaderRequests++;
  if (texts.some(t => t.trim() === zhQuery)) {
    localizedEvidence ||= texts.some(t => t.includes('标记色') && t.includes('青瓷绿')) &&
      !texts.some(t => t.includes('Long-term memory data'));
    return '不知道。';
  }
  return evidenceInFinalRequest ? secret : 'recorded';
}

const model = await modelFixture(fixtureAnswer);
try {
  const env = {...process.env,...model.env, DSH_HOME:join(root,'dsh')};
  const invoke = (...args) => run(process.execPath, [dsh,...args],
    {cwd:workspace,env,timeout:60_000,maxBuffer:8*1024*1024,windowsHide:true});
  await invoke('headless','--dump-config');
  const spec = process.argv[2] ?? (process.env.DSH_SMOKE_PACKAGE ? 'file:' + resolve(process.env.DSH_SMOKE_PACKAGE) : 'link:' + project);
  await invoke('plugin','--profile','headless','add',spec);
  assert.match((await invoke('headless','--dump-config')).stdout,/id: dsh-mind-mem-plugin/);
  const overlay = join(env.DSH_HOME,'profiles','headless','node_modules','dsh-mind-mem-plugin','headless-admin.patch.yml');
  const {version} = JSON.parse(await readFile(join(dirname(overlay),'package.json'),'utf8'));
  const directFacts = Number(version.split('.')[0]) > 0 || Number(version.split('.')[1]) >= 4;
  const headless = (...args) => invoke('headless','--patch',overlay,...args);
  await headless('--approval-policy','never',statement);
  const answer = await headless('--approval-policy','never',query);
  assert.ok(writeRouted, 'Expected extraction on the native DSH model route');
  assert.ok(selectionRouted, 'Second session should send a persisted state to the selector');
  assert.ok(evidenceInFinalRequest, 'Expected grounded plugin context in the answering request');
  assert.ok(answer.stdout.includes(secret), 'Expected DSH to print the fixture answer');
  const beforeAdmin = model.requests.length;
  assert.equal((await headless('/mindmem get rehearsal label')).stdout.trim(),secret);
  assert.match((await headless('/mindmem set launch code = moon')).stdout,/Saved/u);
  assert.equal((await headless('/mindmem get launch code')).stdout.trim(),'moon');
  assert.match((await headless('/mindmem forget launch code')).stdout,/Erased 1/u);
  assert.match((await headless('/mindmem get launch code')).stdout,/No memory/u);
  assert.equal(model.requests.length,beforeAdmin, 'Native management must avoid every generation request');
  assert.match((await headless('/mindmem set 标记色 = 青瓷绿')).stdout,/Saved/u);
  const localized = await headless('--approval-policy','never',zhQuery);
  assert.equal(localizedEvidence,!directFacts, directFacts ? 'A verified literal lookup answers before the reader' :
    'Chinese evidence must reach the real reader request');
  assert.match(localized.stdout,/青瓷绿/u,'An exact supported field should survive a bare reader abstention');
  if (directFacts) {
    await headless('--approval-policy','never','以后不要再分享我的试镜原片。');
    const policy=await headless('--approval-policy','never',ruleQuery);
    assert.match(policy.stdout,/不要再分享.*试镜原片/u);
    assert.equal(ruleReaderRequests,0,'The verified rule answers in a new process without starting the reader');
  }
  console.log('PASS: bundle, native routing, cross-session evidence, direct commands and Chinese answer recovery');
} finally {
  await model.close();
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
