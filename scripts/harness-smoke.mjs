// Boots real headless DSH processes. Only the Messages API is a fixture;
// it lets us inspect the exact requests without a key or a paid model call.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, realpath, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const project = fileURLToPath(new URL('../', import.meta.url));
async function findDsh() {
  if (process.env.DSH_CLI_JS) return resolve(process.env.DSH_CLI_JS);
  if (process.platform === 'win32') {
    const shim = execFileSync('where.exe', ['dsh.cmd'], {encoding:'utf8'}).trim().split(/\r?\n/)[0];
    return join(dirname(shim), 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
  }
  return realpath(execFileSync('which', ['dsh'], {encoding:'utf8'}).trim());
}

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
let modelRequests = 0;
const errors = [];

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

const server = createServer(async (req, res) => {
  try {
    if (req.method === 'GET') {
      res.writeHead(200, {'Content-Type':'application/json'});
      return res.end(JSON.stringify({data:[{id:'deepseek-flash',type:'model',display_name:'Smoke'}]}));
    }
    const chunks = [];
    modelRequests++;
    for await (const part of req) chunks.push(part);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const value = fixtureAnswer(body);
    res.writeHead(200, {'Content-Type':'text/event-stream'});
    function send(type, fields) {
      res.write('event: ' + type + '\ndata: ' + JSON.stringify({type,...fields}) + '\n\n');
    }
    send('message_start', {message:{id:'msg-test',type:'message',role:'assistant',content:[],
      model:body.model,stop_reason:null,usage:{input_tokens:10,output_tokens:0}}});
    send('content_block_start', {index:0,content_block:{type:'text',text:''}});
    send('content_block_delta', {index:0,delta:{type:'text_delta',text:value}});
    send('content_block_stop',{index:0});
    send('message_delta',{delta:{stop_reason:'end_turn',stop_sequence:null},usage:{output_tokens:10}});
    send('message_stop',{});
    res.end();
  } catch (error) {
    errors.push(error);
    res.writeHead(500).end();
  }
});

await new Promise(done => server.listen(0, '127.0.0.1', done));
try {
  const env = {...process.env, DSH_HOME:join(root,'dsh'), DEEPSEEK_API_KEY:'synthetic-local-only',
    DEEPSEEK_BASE_URL:'http://127.0.0.1:' + server.address().port};
  const invoke = (...args) => run(process.execPath, [dsh,...args],
    {cwd:workspace,env,timeout:60_000,maxBuffer:8*1024*1024,windowsHide:true});
  await invoke('headless','--dump-config');
  const spec = process.env.DSH_SMOKE_PACKAGE ? 'file:' + resolve(process.env.DSH_SMOKE_PACKAGE) : 'link:' + project;
  await invoke('plugin','--profile','headless','add',spec);
  assert.match((await invoke('headless','--dump-config')).stdout,/id: dsh-mind-mem-plugin/);
  const overlay = join(env.DSH_HOME,'profiles','headless','node_modules','dsh-mind-mem-plugin','headless-admin.patch.yml');
  const {version} = JSON.parse(await readFile(join(dirname(overlay),'package.json'),'utf8'));
  const directFacts = Number(version.split('.')[0]) > 0 || Number(version.split('.')[1]) >= 4;
  const headless = (...args) => invoke('headless','--patch',overlay,...args);
  await headless('--approval-policy','never',statement);
  const answer = await headless('--approval-policy','never',query);
  assert.deepEqual(errors, []);
  assert.ok(writeRouted, 'Expected extraction on the native DSH model route');
  assert.ok(selectionRouted, 'Second session should send a persisted state to the selector');
  assert.ok(evidenceInFinalRequest, 'Expected grounded plugin context in the answering request');
  assert.ok(answer.stdout.includes(secret), 'Expected DSH to print the fixture answer');
  const beforeAdmin = modelRequests;
  assert.equal((await headless('/mindmem get rehearsal label')).stdout.trim(),secret);
  assert.match((await headless('/mindmem set launch code = moon')).stdout,/Saved/u);
  assert.equal((await headless('/mindmem get launch code')).stdout.trim(),'moon');
  assert.match((await headless('/mindmem forget launch code')).stdout,/Erased 1/u);
  assert.match((await headless('/mindmem get launch code')).stdout,/No memory/u);
  assert.equal(modelRequests,beforeAdmin, 'Native management must avoid every generation request');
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
  await new Promise(done => server.close(done));
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
