// Offline checks for a sanitized transcript. An optional archive is checked against the tested SHA-256.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const { summary, turns } = JSON.parse(
  await readFile(new URL('./report.json', import.meta.url), 'utf8'),
);
assert.equal(summary.dsh, '0.2.2-rc.5');
assert.equal(summary.plugin, '1.1.0-rc.8');
assert.equal(summary.sha256, 'd648c520edb9aaa9d1bef8073197f9fc2182f0a841f82e26dde659f458c1f690');
if (process.argv[2])
  assert.equal(
    createHash('sha256')
      .update(await readFile(process.argv[2]))
      .digest('hex'),
    summary.sha256,
  );
assert.deepEqual(
  [summary.users, summary.databases, summary.workspaces, summary.sessions],
  [2, 1, 1, 29],
);
assert.deepEqual([summary.blockedAttempts, summary.fixtureErrors], [0, 0]);
const applied = {
  'apply-a': '风险',
  'apply-b': '成果',
  'apply-default': '进度',
  'other-user-a': '问题',
  'back-to-a': '风险',
  'after-change': '计划',
  'unchanged-b': '成果',
  'unchanged-default': '进度',
  'unchanged-other-user': '问题',
};
const quotes = {
  'quote-one': ['陈茵', '白石厅'],
  'quote-two': ['林桥', '松影厅'],
  'other-user-quote': ['陈茵', '清荷厅'],
  'original-user-quote': ['陈茵', '白石厅'],
};
const controls = [
  'new-user',
  'report',
  'single-override',
  'negation',
  'after-withdraw',
  'unknown-speaker',
  'other-user-no-dialogue',
];
const names = turns.map((t) => t.name);
assert.equal(turns.length, 29);
assert.equal(new Set(names).size, turns.length);
for (const k of [...Object.keys(applied), ...Object.keys(quotes), ...controls])
  assert.ok(names.includes(k), k);
assert.deepEqual(
  [summary.styleApplications, summary.directQuotes],
  [Object.keys(applied).length, Object.keys(quotes).length],
);
const get = (name) => turns.find((t) => t.name === name);
assert.equal(get('apply-a').prompt, get('other-user-a').prompt);
assert.notEqual(get('apply-a').user, get('other-user-a').user);
assert.equal(get('quote-one').prompt, get('other-user-quote').prompt);
assert.notEqual(get('quote-one').user, get('other-user-quote').user);
assert.equal(get('after-change').prompt, get('after-withdraw').prompt);
assert.ok(names.indexOf('change') < names.indexOf('after-change'));
assert.ok(names.indexOf('withdraw') < names.indexOf('after-withdraw'));
for (const { name, memory, requests, reply, prompt } of turns) {
  const readers = requests.filter((r) => r.route === 'reader');
  if (Object.hasOwn(applied, name)) {
    const heading = applied[name];
    assert.ok(memory.startsWith('按偏好"' + heading + '排在开头"'), name);
    assert.match(memory, /无需提及或复述偏好/u);
    assert.doesNotMatch(memory, /项目|周报时|scope\/|evidence/u);
    assert.equal(readers.length, 1, name);
    assert.deepEqual(readers[0].blocks, [memory, prompt], name);
    assert.equal(reply.split('\n')[0], heading, name);
    assert.doesNotMatch(reply, /偏好|记忆|排在开头|周报时/u);
  } else if (Object.hasOwn(quotes, name)) {
    const [speaker, place] = quotes[name];
    assert.equal(reply, speaker + '说：“读书会改到' + place + '。”', name);
    assert.equal(memory, '问：' + prompt + '\n答：' + reply, name);
    assert.equal(requests.length, 0, name);
  } else {
    assert.equal(memory, '', name);
    if (controls.includes(name)) {
      assert.doesNotMatch(JSON.stringify([requests, reply]), /排在开头|白石厅|松影厅|清荷厅/u);
      if (['other-user-no-dialogue', 'unknown-speaker'].includes(name))
        assert.equal(reply, '不知道。', name);
    }
  }
}
console.log(
  'Verified 29 DSH turns, 9 preference applications, 4 direct quotations and 7 negative controls.',
);
