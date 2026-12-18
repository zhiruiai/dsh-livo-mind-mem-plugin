import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const work = fileURLToPath(new URL('../../dist/int29/', import.meta.url));
export const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const sha256 = {
  'locomo10.json': '79fa87e90f04081343b8c8debecb80a9a6842b76a7aa537dc9fdf651ea698ff4',
  'longmem.json': 'd6f21ea9d60a0d56f34a05b609c79c88a451d2ae03597821ea3d5a9678c3a442',
  'bge.onnx': '6c9c6101a956d62dfb5e7190c538226c0c5bb9cb27b651234b6df063ee7dbfe4',
  'tokenizer.json': 'd241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66',
};
export function checked(name) {
  const bytes = readFileSync(join(work, name));
  assert.equal(hash(bytes), sha256[name], name);
  return bytes;
}

export function fingerprint(dir) {
  const names = readdirSync(dir, { recursive: true })
    .filter((f) => f.endsWith('.js'))
    .map((f) => f.replaceAll('\\', '/'))
    .sort();
  assert(names.length);
  return hash(
    JSON.stringify(
      names.map((f) => [f, hash(readFileSync(join(dir, f), 'utf8').replaceAll('\r\n', '\n'))]),
    ),
  );
}

function locomo({ conversation, qa }) {
  const speakers = [conversation.speaker_a, conversation.speaker_b];
  const rawIds = new Map();
  const history = [];
  for (const key of Object.keys(conversation).filter((k) => /^session_\d+$/.test(k))) {
    const [time, day] = conversation[key + '_date_time'].split(' on ');
    const start = Date.parse(day + ' ' + time + ' UTC');
    assert(Number.isFinite(start));
    for (const [i, turn] of conversation[key].entries()) {
      const person = speakers.indexOf(turn.speaker);
      assert(person >= 0 && !rawIds.has(turn.dia_id));
      const id = 't' + history.length;
      rawIds.set(turn.dia_id, id);
      history.push({ person, id, text: turn.text, at: start + i });
    }
  }
  const questions = [],
    labels = [];
  for (const { question, category, evidence } of qa) {
    if (category === 5 || !evidence.length || !evidence.every((id) => rawIds.has(id))) continue;
    questions.push(question);
    labels.push({
      type: String(category),
      gold: [...new Set(evidence.map((id) => rawIds.get(id)))],
    });
  }
  return {
    history,
    questions,
    labels,
    people: 2,
    k: 1,
    at: Math.max(...history.map((t) => t.at)) + 1,
  };
}

function timestamp(date) {
  const at = Date.parse(date.replace(/\(\w+\)/, '') + ' UTC');
  assert(Number.isFinite(at));
  return at;
}
function longmem(row) {
  const history = [],
    gold = [],
    userGold = [];
  for (const [i, turns] of row.haystack_sessions.entries()) {
    if (row.answer_session_ids.includes(row.haystack_session_ids[i])) gold.push(i);
    const at = timestamp(row.haystack_dates[i]);
    for (const turn of turns) {
      if (turn.role !== 'user' || !turn.content.trim()) continue;
      const id = 't' + history.length;
      history.push({ person: 0, id, text: turn.content, at, session: i });
      if (turn.has_answer) userGold.push(id);
    }
  }
  assert(gold.length && gold.length === row.answer_session_ids.length);
  const questionAt = timestamp(row.question_date);
  const futureTurns = history.filter((t) => t.at > questionAt).length;
  const labels = [{ type: row.question_type, gold, userGold, futureTurns }];
  return {
    history,
    questions: [row.question],
    labels,
    people: 1,
    k: 2,
    at: Math.max(questionAt, ...history.map((t) => t.at)) + 1,
  };
}
export function dataset(name) {
  assert(['longmem', 'locomo'].includes(name));
  const cases =
    name === 'locomo'
      ? JSON.parse(checked('locomo10.json')).map(locomo)
      : JSON.parse(checked('longmem.json'))
          .filter((row) => !row.question_id.includes('_abs'))
          .map(longmem);
  for (const c of cases) {
    c.history.sort((a, b) => a.at - b.at);
    assert(c.history.every((t) => t.text.trim()));
  }
  assert.equal(cases.length, name === 'locomo' ? 10 : 470);
  assert.equal(
    cases.reduce((n, c) => n + c.questions.length, 0),
    name === 'locomo' ? 1527 : 470,
  );
  assert.equal(
    cases.reduce((n, c) => n + c.history.length, 0),
    name === 'locomo' ? 5882 : 114894,
  );
  return cases;
}
