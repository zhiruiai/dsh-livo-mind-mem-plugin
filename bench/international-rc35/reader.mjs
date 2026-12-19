// Keep raw dialogue, selections and both first answers under ignored dist/ only.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { checked, dataset, fingerprint, hash, work } from '../international-rc29/data.mjs';

const systems = { dsh: fingerprint(join(work, 'lib')), mem0: '3.3.1' };
const source = JSON.parse(checked('locomo10.json'));
const output = join(work, 'first-answers.jsonl');
const params = { model: 'qwen-1.5b', temperature: 0, seed: 42, max_tokens: 32, stream: false };
const instruction =
  'Answer the question using only the dated conversation excerpts. Give just the shortest answer, with no explanation. Use commas for lists. For relative dates give the date when known. If unsupported, respond Unknown.';
const tasks = [];
for (const [i, { history, questions, labels }] of dataset('locomo').entries()) {
  const raw = source[i].conversation;
  const names = [raw.speaker_a, raw.speaker_b];
  const turns = new Map(history.map((t) => [t.id, t]));
  const inputs = Object.fromEntries(
    Object.entries(systems).map(([arm, key]) => [
      arm,
      JSON.parse(readFileSync(join(work, 'locomo', arm, key, i + '.json'))),
    ]),
  );
  // Fixed, answer-independent sample. Neither the labels nor answer text enter the request.
  const sample = questions
    .map((_, j) => ({ j, order: hash('locomo-rc35/' + i + '/' + j) }))
    .sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0))
    .slice(0, 10);
  for (const { j } of sample) {
    const arms = Object.keys(inputs);
    if (tasks.length % 4) arms.reverse();
    for (const arm of arms) {
      const ids = inputs[arm].flatMap((part) => part.rows[j]);
      assert(ids.length <= 2);
      const snippets = ids
        .map((id) => turns.get(id))
        .sort((a, b) => a.at - b.at)
        .map(
          (t) => new Date(t.at).toISOString().slice(0, 10) + ' ' + names[t.person] + ': ' + t.text,
        );
      const messages = [
        { role: 'system', content: instruction },
        { role: 'user', content: snippets.join('\n') + '\nQuestion: ' + questions[j] },
      ];
      const body = JSON.stringify({ ...params, messages });
      tasks.push({ i, j, arm, type: labels[j].type, request: hash(body), body });
    }
  }
}
assert.equal(tasks.length, 200);
const completed = existsSync(output)
  ? readFileSync(output, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)
  : [];
assert(completed.length <= tasks.length);
for (const [k, { body, ...task }] of tasks.entries()) {
  if (k < completed.length) {
    const { answer, finish, ...saved } = completed[k];
    assert.deepEqual(saved, task);
    continue;
  }
  const response = await fetch('http://127.0.0.1:19948/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
    signal: AbortSignal.timeout(180000),
  });
  assert(response.ok, 'local reader ' + response.status);
  const { choices } = await response.json();
  const answer = choices[0].message.content.trim();
  appendFileSync(
    output,
    JSON.stringify({ ...task, answer, finish: choices[0].finish_reason }) + '\n',
  );
  if ((k + 1) % 10 === 0) console.log(k + 1, new Date().toISOString());
}
writeFileSync(
  join(work, 'reader.json'),
  JSON.stringify(
    { systems, params, instruction, requests: hash(JSON.stringify(tasks.map((t) => t.request))) },
    null,
    2,
  ) + '\n',
);
