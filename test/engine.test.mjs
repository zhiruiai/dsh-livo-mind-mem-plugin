import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { MemoryEngine } from '../lib/memory/engine.js';

const scope = { role: 'copilot', subject: 'u', audience: ['u'] };
const event = (id, text, at = 10, extra = {}) => ({ ...scope, speaker: 'u', id, at, text, ...extra });
const query = (text, extra = {}) => ({ ...scope, text, at: 100, ...extra });
function memory(t) {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  return engine;
}

test('ingests first-person bilingual declarations, resolves aliases and source provenance', t => {
  const e = memory(t);
  assert.equal(e.write(event('a', '我的时区是珀斯。')).stored, 1);
  assert.equal(e.recall(query('What is my time zone?')).value, '珀斯');
  e.write(event('b', 'Actually, my timezone is Copenhagen.', 20));
  assert.equal(e.recall(query('我在哪个时区？')).value, 'Copenhagen');
  const past = e.recall(query('timezone?', {asOf: 15}));
  assert.equal(past.evidence[0].id, 'a');
  assert.equal(past.evidence[0].text, '我的时区是珀斯。');
  assert.equal(e.recall(query('timezone?', {at: 5})).action, 'skip');
  assert.equal(e.write(event('q', 'My time zone is what?')).stored, 0);
  assert.equal(e.write(event('sensitive', 'My API key is a-private-value.')).stored, 0);
  assert.equal(e.write(event('r', 'My timezone is Utah.', 25, {facts: []})).stored, 0);
});

test('same trigger, independently stored agreements change behavior in two languages', t => {
  for (const [statement, utterance, value] of [
    ['当我说「开始评审」时，请先列风险。', '开始评审。', '先列风险'],
    ['When I say “open the meeting”, report the milestones.', 'Open the meeting.', 'report the milestones'],
    ['When I say “open the meeting”, ask for questions.', 'Open the meeting.', 'ask for questions'],
  ]) {
    const e = memory(t);
    assert.equal(e.write(event('a', statement)).stored, 1);
    const result = e.recall(query(utterance));
    assert.equal(result.value, value);
    assert.equal(result.action, 'adapt');
    assert.equal(result.evidence[0].id, 'a');
    const reported = statement.startsWith('当') ? '同事说要开始评审。' : 'My colleague said to open the meeting.';
    assert.equal(e.recall(query(reported)).action, 'skip');
  }
});

test('source ownership, audience and concurrent honest disagreement', t => {
  const e = memory(t);
  assert.equal(e.write(event('hearsay', 'My timezone is Berlin.', 3, {speaker:'b'})).stored, 0);
  const group = ['u','b'];
  e.write(event('public', 'My timezone is Lisbon.', 3, {audience:group}));
  e.write(event('private', 'My timezone is Budapest.', 10));
  assert.equal(e.listStates(query('', {audience:group})).length, 0);
  assert.equal(e.recall(query('timezone?', {audience:group, selection:{keys:['timezone']}})).action, 'skip');
  assert.equal(e.recall(query('timezone?', {role:'other'})).action, 'skip');
  e.write(event('other-report', 'My timezone is Athens.', 10));
  assert.equal(e.recall(query('timezone?')).action, 'clarify');
});

test('conditional states, bounded selection, expiry and ranked candidate view', t => {
  const e = memory(t);
  e.write(event('s', 'Use short lines when drafting.', 1, {facts: [{
    key:'drafting', cue:'draft', value:'short lines', mode:'adapt', kind:'boundary', until:30,
  }]}));
  e.write(event('name', 'Please call me Ari.', 2));
  assert.deepEqual(e.listStates(query('draft', {at:20,limit:1})), [
    { key:'drafting', cue:'draft', kind:'boundary', value:'short lines', mode:'adapt' },
  ]);
  const result = e.recall(query('Unrelated surface forms', {at:20, selection: {keys:['drafting','name','fake']}}));
  assert.deepEqual(result.items.map(x => x.value).sort(), ['Ari', 'short lines']);
  assert.equal(result.action, 'adapt');
  assert.equal(result.evidence.length, 2);
  assert.equal(e.recall(query('draft?', {at:31})).action, 'skip');
  assert.equal(e.recall(query('This time, be detailed.',{at:20})).value, 'be detailed.');
  assert.equal(e.recall(query('draft?',{at:20})).value, 'short lines');
});

test('event identity is idempotent and cannot be reused to widen visibility', t => {
  const e = memory(t), input = event('e', 'My editor is Emacs.');
  e.write(input);
  assert.equal(e.write(input).duplicate, true);
  assert.throws(() => e.write({...input, audience:['u','b']}), /different payload/);
  assert.equal(e.recall(query('editor?',{audience:['u','b']})).action,'skip');
  assert.throws(() => e.write({...input, id:'bad', facts:[{key:'editor',value:'vi',quote:'not from source'}]}), /quote/);
  assert.equal(e.write({...input,id:'bad'}).stored, 1);
});

test('erasure removes shared evidence and blocks late events across restart', t => {
  const dir = mkdtempSync(join(tmpdir(),'mind-memory-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const path = join(dir,'state.db');
  let e = new MemoryEngine(path);
  try {
    const multi = event('both','I use Vim in Taipei.',10,{facts:[
      {key:'editor',value:'Vim'}, {key:'city',value:'Taipei'},
    ]});
    e.write(multi);
    const remove = { ...scope, id:'erase', speaker:'u', at:20, key:'city' };
    assert.equal(e.forget({...remove,speaker:'b'}).deleted,0);
    assert.equal(e.forget(remove).deleted,2);
    e.close();
    e = new MemoryEngine(path);
    assert.equal(e.forget(remove).duplicate,true);
    assert.equal(e.write(multi).duplicate,true);
    assert.equal(e.write({...multi,id:'late'}).stored,0);
    assert.deepEqual(e.listStates(query('',{asOf:11})),[]);
    e.write(event('new','My city is Lima.',21));
    assert.equal(e.recall(query('city?')).value,'Lima');
    e.forget({...remove,id:'all',at:25,key:undefined});
    assert.equal(e.write(event('novel','My badge is teal.',19)).stored,0);
  } finally { e.close(); }
});

test('independent processes racing one event produce a single insertion', async t => {
  const dir = mkdtempSync(join(tmpdir(),'mind-race-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const path = join(dir,'state.db');
  const script = `import {MemoryEngine} from ${JSON.stringify(new URL('../lib/memory/engine.js',import.meta.url).href)};
    const e=new MemoryEngine(process.argv[1]);
    console.log(e.write(${JSON.stringify(event('same','My editor is Vim.'))}).stored); e.close();`;
  const run = () => new Promise((resolve,reject) => {
    const child = spawn(process.execPath,['--input-type=module','-e',script,path], {windowsHide:true});
    let output='', errors='';
    child.stdout.on('data', chunk => output += chunk);
    child.stderr.on('data', chunk => errors += chunk);
    child.on('error',reject);
    child.on('close',code => code ? reject(new Error(errors)) : resolve(Number(output.trim())));
  });
  const counts = await Promise.all(Array.from({length:4},run));
  assert.equal(counts.reduce((a,b) => a+b,0),1);
});
