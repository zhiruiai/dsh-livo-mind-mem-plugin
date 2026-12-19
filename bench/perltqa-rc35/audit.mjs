// Reproduce the intake failure with the frozen implementation. No embeddings,
// model or API calls. The generated mixed inputs must be in place.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fingerprint, hash } from '../international-rc29/data.mjs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const read = (f, expected) => {
  const content = readFileSync(new URL(f, import.meta.url));
  if (expected) assert.equal(hash(content), expected);
  return JSON.parse(content);
};
const cache = '../../dist/perlt35/';
const protocol = read('mixed.protocol.json');
const reports = read(cache + 'mixed/candidate.json');
const input = read('inputs.json', protocol.inputs_sha256);
const raw = read(cache + 'perltmem.json', protocol.raw_sha256.perltmem);
const lib = resolve(process.argv[2] ?? 'lib');
const code = fingerprint(lib);
assert.equal(code, read('../international-rc35/longmem-metrics.json').sha256.libJsLf);
const load = (name) => import(pathToFileURL(resolve(lib, name)).href);
const { MemoryEngine, isConversationSource, isEpisodicStatement } = await load('memory/engine.js');
const { factsForWrite } = await load('retrieval/selection.js');
assert.equal(reports.hash, protocol.candidate_sha256);
assert.equal(reports.inputs, protocol.inputs_sha256);
const flatten = (value) => (typeof value === 'string' ? value : value.map(flatten).join('\n'));
const scripts = new Set(
  raw.flatMap((person) =>
    Object.values(person.dialogues).map((dialogue) =>
      Object.entries(dialogue.contents)
        .map(([stamp, turns]) => stamp + '\n' + flatten(turns))
        .join('\n'),
    ),
  ),
);
const result = {
  people: 0,
  records: 0,
  observed: 0,
  transcripts: 0,
  eligible: 0,
  storedOnDirectWrite: 0,
};
for (const [i, scene] of input.entries()) {
  const engine = new MemoryEngine(':memory:');
  const direct = new MemoryEngine(':memory:');
  const scope = {
    role: 'assistant',
    subject: scene.title,
    speaker: scene.title,
    audience: [scene.title],
  };
  const start = Date.UTC(2026, 0, 1);
  result.people++;
  for (const [idx, row] of scene.records.entries()) {
    const data = { ...scope, ...row, at: start + idx };
    const facts = factsForWrite(engine, data, null);
    const chat = isConversationSource(data.text);
    const eligible = Boolean(facts?.length || chat || (!facts && isEpisodicStatement(data.text)));
    if (eligible)
      engine.write({ ...data, facts, ...(chat && { captureEpisodes: 'conversation' }) });
    result.records++;
    if (!scripts.has(data.text)) continue;
    result.transcripts++;
    result.eligible += Number(eligible);
    assert(
      data.text.includes('\n') && !/^(?:我|咱们|本人|(?:my|our|I|we)\b)/iu.test(data.text.trim()),
    );
    // Verify that removing only the harness prefilter would not recover a transcript.
    result.storedOnDirectWrite += Number(
      direct.write({ ...data, facts, captureEpisodes: 'conversation' }).stored > 0,
    );
  }
  const seen = engine.listObservations({
    ...scope,
    at: start + scene.records.length + 1,
    text: '',
  });
  const ids = [...new Set(seen.map((r) => r.id))];
  assert.deepEqual(ids, reports.stats[i].observationIds);
  result.observed += ids.length;
  direct.close();
  engine.close();
}
assert.deepEqual(result, {
  people: 32,
  records: 2155,
  observed: 1472,
  transcripts: 671,
  eligible: 0,
  storedOnDirectWrite: 0,
});
console.log(result);
