import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { glob, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { suiteFile as local, verifyCandidate } from './suite.mjs';

const [arm, sourcePath, output] = process.argv.slice(2);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const budgetBytes = await readFile(local('budget-protocol.json'));
const budget = JSON.parse(budgetBytes);
const proto = await readFile(local('protocol.json'));
assert.equal(sha(proto), budget.primaryProtocolSha256);
const inputs = await readFile(local('cases.json'));
const protocol = JSON.parse(proto);
assert.equal(sha(inputs), protocol.casesSha256);
assert.ok(protocol.arms.includes(arm) && output);
const source = JSON.parse(await readFile(sourcePath));
const rows = [];
const add = (scene, strings, audit) => {
  const parts = strings
    .filter((s) => typeof s === 'string' && s.trim())
    .slice(0, 2)
    .map((s) => [...s].slice(0, 160).join(''));
  rows.push({
    id: scene.id,
    context: parts.join('\n'),
    partLengths: parts.map((p) => [...p].length),
    ...audit,
  });
};
if (arm === 'mem0') {
  assert.equal(source.casesSha256, protocol.casesSha256);
  for (const scene of JSON.parse(inputs)) {
    const sdk = source.rows.find((r) => r.id === scene.id);
    add(scene, sdk.results ?? [], { writes: sdk.writes, writeFailed: sdk.writeFailed });
  }
} else {
  // sourcePath is the original native run marker. Read only input events for scope and time.
  if (arm === 'candidate' && budget.candidateLock) await verifyCandidate(source.sha256);
  else assert.equal(source.sha256, budget.packages[arm]);
  assert.equal(source.protocol, sha(proto));
  const profile = join(source.root, 'profiles', 'headless');
  const lib = join(profile, 'node_modules', 'dsh-mind-mem-plugin', 'lib');
  const load = (path) => import(pathToFileURL(join(lib, path + '.js')).href);
  const { MemoryEngine } = await load('memory/engine');
  const { selectMemory } = await load('retrieval/selection');
  const { responseContext } = await load('harness/recall-context');
  const path = join(profile, 'mind-mem', 'memory.sqlite');
  const db = new DatabaseSync(path, { readOnly: true });
  const logs = join(source.root, 'logs');
  const files = await Array.fromAsync(glob('**/session*.jsonl', { cwd: logs }));
  const selectScope = db.prepare(
    'SELECT role,subject FROM mem_receipts WHERE id = ? UNION SELECT role,subject FROM mem_observations WHERE id = ? UNION SELECT role,subject FROM mem_states WHERE id = ?',
  );
  const engine = new MemoryEngine(path);
  try {
    for (const scene of JSON.parse(inputs)) {
      let scope;
      let at = 0;
      const writes = [];
      for (const [i, text] of scene.text.entries()) {
        const snapshot = JSON.parse(
          await readFile(join(source.root, scene.id, 'input-' + i + '.response.json')),
        );
        const header = snapshot.stdout
          .trim()
          .split(/\r?\n/u)
          .map(JSON.parse)
          .find((e) => e.type === 'session');
        const file = files.find((p) => p.split(/[\\/]/u).includes(header.sessionId));
        const events = (await readFile(join(logs, file), 'utf8'))
          .trim()
          .split(/\r?\n/u)
          .map(JSON.parse);
        const user = events.find((e) => e.type === 'user/message' && e.data.source.kind === 'user');
        assert.deepEqual(
          user.data.content.map((b) => b.text),
          [text],
        );
        // Only the position within this synthetic case belongs in a public report.
        writes.push(i + 1);
        const ids = selectScope.all(user.data.id, user.data.id, user.data.id);
        assert.ok(ids.length <= 1);
        if (ids.length) {
          if (scope) assert.deepEqual(scope, ids[0]);
          scope = ids[0];
        }
        assert.ok(Number.isFinite(user.time));
        at = Math.max(at, user.time);
      }
      if (!scope) {
        add(scene, [], { reason: 'no admitted sources', writes, writeFailed: false });
        continue;
      }
      const request = {
        ...scope,
        speaker: scope.subject,
        audience: [scope.subject],
        at: at + 1,
        text: scene.query,
      };
      const selected = await selectMemory({
        engine,
        read: request,
        reasoner: false,
        mind: true,
        semantic: { url: 'http://127.0.0.1:19872/v1/embeddings', model: protocol.embeddings },
      });
      const data = responseContext(
        selected.result,
        selected.plan,
        new Set(),
        selected.states,
        scene.query,
      );
      const quotes =
        data?.evidence?.map((e) => e.quote) ??
        (data?.items ?? []).flatMap((item) => {
          if (!['adapt', 'explicit'].includes(item.action) || !item.evidence?.length) return [];
          const cited = item.evidence.map((e) => e.quote).filter(Boolean);
          return cited.length
            ? cited
            : item.key && item.value
              ? [item.key + '＝' + item.value]
              : [];
        });
      add(scene, quotes, { reason: selected.result.reason, writes, writeFailed: false });
    }
  } finally {
    db.close();
    engine.close();
  }
}
await writeFile(
  output,
  JSON.stringify(
    {
      arm,
      packageSha256: arm === 'mem0' ? undefined : source.sha256,
      budgetProtocolSha256: sha(budgetBytes),
      casesSha256: sha(inputs),
      rows,
    },
    null,
    2,
  ) + '\n',
  { flag: 'wx' },
);
