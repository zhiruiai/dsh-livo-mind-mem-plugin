// Compare deterministic local recall. No model, vector service, host or persistent DB.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const [base, candidate] = process.argv.slice(2);
assert(base && candidate, 'node bench/v11/local.mjs <baseline-lib> <candidate-lib>');
const corpora = ['unseen', 'holdout', 'replay'].flatMap(
  (file) => JSON.parse(readFileSync(new URL('./' + file + '.json', import.meta.url))).cases,
);
async function assess(dir) {
  const path = pathToFileURL(resolve(dir)).href;
  const { MemoryEngine } = await import(path + '/memory/engine.js');
  const { selectMemory } = await import(path + '/retrieval/selection.js');
  const { verifyLinkedAnswer } = await import(path + '/retrieval/linked-recall.js');
  const reports = [];
  for (const question of corpora) {
    const engine = new MemoryEngine(':memory:');
    try {
      const at = new Date(2026, 11, 16, 12).valueOf();
      const scope = {
        role: 'assistant',
        speaker: 'sample',
        subject: 'sample',
        audience: ['sample'],
      };
      for (const [idx, text] of question.text.entries())
        engine.write({
          ...scope,
          at: at + idx,
          id: String(idx),
          text,
          captureEpisodes: 'conversation',
        });
      const read = { ...scope, text: question.query, at: at + 5000 };
      const { result } = await selectMemory({ read, engine, reasoner: false, mind: true });
      const answer = verifyLinkedAnswer(engine, read, result.evidence ?? [], 'request');
      reports.push({ id: question.id, result, answer });
    } finally {
      engine.close();
    }
  }
  return reports;
}
const before = await assess(base);
const after = await assess(candidate);
assert.equal(before.length, 76);
assert.deepEqual(before, after);
console.log(
  '76 local selections, citations and verified linked answers identical. With direct linked proof:',
  after.filter((r) => r.answer).length,
);
