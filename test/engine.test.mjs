import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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

test('private reads share one state scan only until the next change in time or ownership', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mind-view-'));
  const file = join(dir, 'data.sqlite');
  const reader = new MemoryEngine(file),
    writer = new MemoryEngine(file);
  t.after(() => {
    writer.close();
    reader.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const facts = Array.from({ length: 18 }, (_, i) => ({ key: 'desk' + i, value: 'north' }));
  assert.equal(reader.write(event('batch', 'north', 1, { facts })).stored, facts.length);
  reader.write(event('old', 'My timezone is Paris.', 2));
  reader.write(
    event('scheduled', 'London', 3, {
      facts: [{ key: 'timezone', value: 'London', effectiveAt: 20, until: 30 }],
    }),
  );
  reader.write(event('late', 'My timezone is Tokyo.', 40));
  const prepared = t.mock.method(DatabaseSync.prototype, 'prepare');
  const read = (at, options) => reader.recall(query('我的时区？', { at, ...options })).value;
  assert.equal(read(10), 'Paris');
  assert.equal(read(15, { selection: { keys: ['时区'] } }), 'Paris');
  assert.equal(reader.listStates(query('timezone', { at: 19, limit: 1 }))[0].value, 'Paris');
  const scans = prepared.mock.calls.filter((c) =>
    /FROM mem_states s\s+LEFT JOIN mem_observations/u.test(c.arguments[0]),
  );
  assert.equal(scans.length, 1);
  assert.equal(read(20), 'London');
  assert.equal(read(21, { audience: ['u', 'b'] }), null);
  assert.equal(read(22, { conversationStart: { at: 12 } }), null);
  assert.equal(read(23, { asOf: 10 }), 'Paris');
  assert.equal(read(30), null);
  assert.equal(read(40), 'Tokyo');
  assert.equal(read(15), 'Paris');
  assert.equal(read(41, { role: 'other' }), null);
  assert.equal(read(42), 'Tokyo');
  writer.write(event('update', 'My timezone is Berlin.', 43));
  assert.equal(read(44), 'Berlin');
  writer.forget({ ...scope, speaker: 'u', id: 'forget', key: 'timezone', at: 45 });
  assert.equal(read(46, { selection: { keys: ['时区'] } }), null);
  assert.equal(read(47), null);
  reader.write(event('restore', 'My timezone is Lima.', 48));
  assert.equal(read(49), 'Lima');
});

test('different prompts on a private view rank labels, cues and quotes like a fresh read', t => {
  const e = memory(t);
  const facts = Array.from({ length: 12 }, (_, i) => ({ key: 'desk' + i, value: 'north' }));
  e.write(event('batch', 'north', 1, { facts }));
  e.write(event('old', 'My timezone is Paris.', 2));
  e.write(event('studio', '周末去工作室整理摄影器材。', 3, {
    facts: [{ key: 'plans', cue: '周末安排', value: '工作室' }],
  }));
  e.write(event('tied', 'I plan a bike trip.', 3, {
    facts: [{ key: 'plans', cue: 'cycling', value: 'bike trip' }],
  }));
  const ranked = read => e.listStates(read).map(state => [state, state.lexicalScore]);
  for (const text of ['我的时区？', '周末安排', '摄影器材放在工作室吗？', 'bike trip', 'cycling', 'time zone']) {
    const read = query(text, { includeEvidence: true });
    assert.deepEqual(ranked(read), ranked({ ...read, asOf: read.at }));
    assert.deepEqual(e.recall(read), e.recall({ ...read, asOf: read.at }));
  }
  const selected = query('lookup', { selection: { keys: ['时区', 'plans', 'missing', 'desk1'] } });
  assert.deepEqual(e.recall(selected), e.recall({ ...selected, asOf: selected.at }));
});

test('private archive reads share immutable sources only while their scope and lifetime hold', t => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-archive-'));
  const path = join(dir, 'view.sqlite');
  const e = new MemoryEngine(path, { observationDays: 1 });
  const writer = new MemoryEngine(path);
  t.after(() => { writer.close(); e.close(); rmSync(dir, {recursive:true, force:true}); });
  const facts = Array.from({length:16}, (_,i) => ({key:'desk'+i, value:'north'}));
  e.write(event('batch', 'north', 1, {facts}));
  const chat = '方宁：我的讲座在小礼堂。\n郑云：我也去听。';
  e.importDialogue(event('early', chat, 10));
  e.importDialogue(event('later', chat, 30));
  const archive = (at, extra={}) => e.listObservations(query('讲座在哪？', {at,speaker:'u',...extra}), 'passage');
  const rows = archive(10);
  assert.deepEqual(rows.map(r=>r.id), ['early']);
  const original = rows.pop();
  assert.ok(Object.isFrozen(original));
  assert.strictEqual(archive(11)[0], original);
  assert.deepEqual(e.listObservations(query('', {at:11,speaker:'u'})), []);
  for (const extra of [{speaker:undefined},{speaker:'guest'},{audience:['u','guest']},{role:'other'},{asOf:9},{conversationStart:{at:12}}])
    assert.deepEqual(archive(15,extra), []);
  assert.deepEqual(archive(29).map(r=>r.id), ['early']);
  assert.deepEqual(archive(30).map(r=>r.id), ['later','early']);
  assert.deepEqual(archive(86400010).map(r=>r.id), ['later']);
  assert.deepEqual(archive(86400030), []);
  assert.equal(archive(40).length, 2);
  writer.forget({...scope, speaker:'u', at:50,id:'drop'});
  assert.deepEqual(archive(51), []);
});

test('a selected generic key still yields to a hidden or expired scoped override', (t) => {
  const e = memory(t);
  const audience = ['u', 'b'];
  e.write(event('public', 'Vim', 1, { audience, facts: [{ key: 'editor', value: 'Vim' }] }));
  e.write(
    event('office', 'Nova', 2, { facts: [{ key: 'scope/work/editor', value: 'Nova', until: 10 }] }),
  );
  const selection = { keys: ['编辑器'] };
  assert.equal(e.recall(query('editor', { at: 5, audience, selection })).value, 'Vim');
  assert.equal(e.recall(query('work editor', { at: 5, audience, selection })).action, 'skip');
  assert.equal(e.recall(query('work editor', { at: 10, selection })).action, 'skip');
});
