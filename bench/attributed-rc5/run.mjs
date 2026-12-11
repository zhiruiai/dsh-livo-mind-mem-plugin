import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { verifyEmbeddings } from '../c3-holdout-v4/verify-embeddings.mjs';

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const samples = readFileSync(new URL('scenes.tsv', import.meta.url));
assert.equal(sha(samples), 'dde1fcf3ad2dcf859767b6f5a6900148935bbd94c7fe8bfceab01c6440c60f5c');
const scenes = samples
  .toString('utf8')
  .trimEnd()
  .split(/\r?\n/)
  .slice(1)
  .map((line) => {
    const [id, dialogue, index, positive, absent, negative] = line.split('\t');
    const turns = dialogue.split('|');
    assert(!dialogue.includes(absent) && negative.includes(absent));
    assert(turns[Number(index) - 1]?.includes('：'));
    return { id, turns, target: Number(index) - 1, positive, negative };
  });
assert.equal(scenes.length, 24);
const initial = process.argv[4] === '--initial';
const versions = {
  rc4: '368e128a9a861e62c7af4b146e9d449ba516c4a66fa5983c1cf3fc0aa45f260f',
  rc5: initial
    ? '9ec5e62eb6a37d908568f38b79708d7dd6a2628dff518aaec311fd96008a4b59'
    : 'a6bd3c50d8fd2b588cbd7e5b67dfdd51ec611d9ca7acaa6c61d5a23ca913d913',
};
const root = mkdtempSync(join(tmpdir(), 'dsh-attribution-'));
process.env.MEM0_DIR = root;
process.env.MEM0_TELEMETRY = 'false';
const mem0Version = JSON.parse(
  readFileSync(new URL('../node_modules/mem0ai/package.json', import.meta.url)),
).version;
assert.equal(mem0Version, '3.3.1');
const { Memory } = await import('mem0ai/oss');
let requests = 0;
let errors = 0;
const proxy = createServer(async (req, res) => {
  try {
    assert.equal(req.url, '/v1/embeddings');
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const response = await fetch('http://127.0.0.1:19872/v1/embeddings', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    });
    await verifyEmbeddings(response, body, 512);
    requests++;
    res
      .writeHead(200, { 'content-type': 'application/json' })
      .end(Buffer.from(await response.arrayBuffer()));
  } catch {
    errors++;
    res.writeHead(502).end('Embedding validation failed');
  }
});
await new Promise((done) => proxy.listen(0, '127.0.0.1', done));
const endpoint = 'http://127.0.0.1:' + proxy.address().port + '/v1';
const semantic = { model: 'bge-small-zh-v1.5', url: endpoint + '/embeddings', timeoutMs: 30000 };
const results = {};
try {
  for (const [i, arm] of ['rc4', 'rc5', 'mem0'].entries()) {
    const before = requests;
    let load, memory;
    if (arm === 'mem0') {
      memory = new Memory({
        embedder: {
          provider: 'openai',
          config: { apiKey: 'local', baseURL: endpoint, embeddingDims: 512, model: semantic.model },
        },
        vectorStore: {
          provider: 'memory',
          config: { dimension: 512, dbPath: join(root, 'vectors.db') },
        },
        llm: {
          provider: 'openai',
          config: { apiKey: 'local', baseURL: endpoint, model: 'unused-in-raw-mode' },
        },
        historyDbPath: join(root, 'history.db'),
      });
    } else {
      const archive = process.argv[i + 2];
      assert.equal(sha(readFileSync(archive)), versions[arm]);
      const dir = join(root, arm);
      mkdirSync(dir);
      execFileSync('tar', ['-xf', archive, '-C', dir]);
      const module = (file) => import(pathToFileURL(join(dir, 'package/lib', file + '.js')).href);
      load = {
        ...(await module('memory/engine')),
        ...(await module('retrieval/selection')),
        ...(await module('harness/recall-context')),
      };
    }
    const rows = [];
    for (const scene of scenes) {
      const subject = 'scene-' + scene.id;
      const scope = { subject, speaker: subject, audience: [subject], role: 'assistant' };
      const db = load && new load.MemoryEngine(':memory:');
      try {
        for (const [n, text] of scene.turns.entries()) {
          const id = 't' + n;
          if (memory) {
            await memory.add([{ role: 'user', content: text }], {
              userId: subject,
              infer: false,
              metadata: { subject, id },
            });
          } else {
            const input = { ...scope, text, id, at: 100 + n };
            const facts = load.factsForWrite(db, input, null);
            const accepted = load.isConversationSource(text);
            if (facts?.length || accepted || (!facts && load.isEpisodicStatement(text)))
              db.write({ ...input, facts, ...(accepted && { captureEpisodes: 'conversation' }) });
          }
        }
        const pair = {};
        for (const kind of ['positive', 'negative']) {
          const text = scene[kind];
          let cited;
          if (memory) {
            const r = await memory.search(text, { filters: { user_id: subject }, topK: 2 });
            assert(r.results.every((v) => v.metadata.subject === subject));
            cited = r.results.map((v) => ({ id: v.metadata.id, quote: v.memory }));
          } else {
            const r = await load.selectMemory({
              engine: db,
              read: { ...scope, text, at: 120 },
              mind: true,
              reasoner: false,
              semantic,
            });
            const c = load.responseContext(r.result, r.plan, new Set(), r.states, text);
            cited =
              c?.evidence ??
              c?.items?.flatMap((v) =>
                v.action === 'explicit' ? [{ id: v.evidence?.[0]?.id, quote: v.value }] : [],
              ) ??
              [];
          }
          const shown = cited.filter((v) => v.quote).slice(0, 2);
          pair[kind] = shown.map((v) => v.id);
          if (kind === 'positive')
            pair.targetRank =
              shown.findIndex(
                (v) => v.id === 't' + scene.target && v.quote === scene.turns[scene.target],
              ) + 1;
        }
        rows.push({ scene: scene.id, ...pair });
      } finally {
        db?.close();
      }
    }
    assert.equal(errors, 0);
    assert(requests > before);
    results[arm] = {
      top1: rows.filter((r) => r.targetRank === 1).length,
      top2: rows.filter((r) => r.targetRank > 0).length,
      falsePositive: rows.filter((r) => r.negative.length > 0).length,
      embeddingRequests: requests - before,
      rows,
    };
    console.log(arm, results[arm].top1, results[arm].top2, results[arm].falsePositive);
  }
} finally {
  proxy.closeAllConnections();
  await new Promise((done) => proxy.close(done));
}
writeFileSync(
  new URL(initial ? 'initial-results.json' : 'results.json', import.meta.url),
  JSON.stringify({ versions, mem0Version, scenes: scenes.length, results }, null, 2) + '\n',
);
