import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { suiteFile as file, preflight } from './suite.mjs';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const protocol = JSON.parse(await readFile(file('protocol.json')));
await preflight(protocol);
const input = await readFile(file('cases.json'));
assert.equal(hash(input), protocol.casesSha256);
const dir = await mkdtemp(join(tmpdir(), 'desk-core-mem0-'));
process.env.MEM0_DIR = dir;
process.env.MEM0_TELEMETRY = 'false';
const pkg = JSON.parse(await readFile(file('../node_modules/mem0ai/package.json')));
assert.equal(pkg.version, '3.3.1');
const { Memory } = await import('mem0ai/oss');
const output = process.argv[2];
const verbatim = process.argv[3] === '--verbatim';
assert.ok(process.argv.length === 3 || (process.argv.length === 4 && verbatim));
assert.ok(output, 'node extract.mjs <new output.json>');
await writeFile(output + '.started', JSON.stringify({ cases: hash(input) }), { flag: 'wx' });

let audit;
const proxy = createServer(async (req, res) => {
  try {
    const parts = [];
    for await (const part of req) parts.push(part);
    const body = JSON.parse(Buffer.concat(parts));
    assert.equal(req.url, '/v1/chat/completions');
    assert.equal(body.model, protocol.model);
    assert.equal(body.response_format.type, 'json_object');
    const wire = JSON.stringify({ ...body, max_tokens: 2048 });
    const upstream = await fetch('http://127.0.0.1:19945/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: wire,
      signal: AbortSignal.timeout(300000),
    });
    assert.equal(upstream.status, 200);
    const response = await upstream.text();
    const choice = JSON.parse(response).choices[0];
    audit.push({
      status: upstream.status,
      finish: choice.finish_reason,
      requestSha256: hash(wire),
      responseSha256: hash(response),
    });
    res.writeHead(200, { 'content-type': 'application/json' }).end(response);
  } catch (error) {
    audit.push({ transportError: String(error) });
    res.writeHead(502).end('Invalid local extraction response.');
  }
});
await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
const memory = new Memory({
  llm: {
    provider: 'openai',
    config: {
      model: protocol.model,
      apiKey: 'local',
      baseURL: 'http://127.0.0.1:' + proxy.address().port + '/v1',
      timeout: 300000,
    },
  },
  embedder: {
    provider: 'openai',
    config: {
      model: protocol.embeddings,
      apiKey: 'local',
      baseURL: 'http://127.0.0.1:19872/v1',
      embeddingDims: 512,
    },
  },
  vectorStore: { provider: 'memory', config: { dimension: 512, dbPath: join(dir, 'vectors.db') } },
  historyDbPath: join(dir, 'history.db'),
});
const rows = [];
try {
  for (const scene of JSON.parse(input)) {
    audit = [];
    const writes = [];
    const userId = protocol.suite + '-' + scene.id;
    const sdkErrors = [];
    const oldError = console.error;
    console.error = (...args) => sdkErrors.push(String(args[0]).slice(0, 220));
    try {
      for (const content of scene.text) {
        const saved = await memory.add([{ role: 'user', content }], {
          infer: !verbatim,
          userId,
          metadata: { scene: userId },
        });
        writes.push(saved.results.length);
      }
      const found = await memory.search(scene.query, { topK: 2, filters: { user_id: userId } });
      assert.ok(found.results.every((r) => r.metadata.scene === userId));
      const results = found.results.map((r) => r.memory);
      const context =
        verbatim || protocol.fullNativeResults === true
          ? results.join('\n')
          : results.map((s) => [...s].slice(0, 160).join('')).join('\n');
      rows.push({ id: scene.id, writes, results, context, audit, sdkErrors, writeFailed: false });
    } catch (error) {
      rows.push({
        id: scene.id,
        writes,
        context: '',
        audit,
        sdkErrors,
        writeFailed: true,
        reason: String(error).slice(0, 160),
      });
    } finally {
      console.error = oldError;
    }
    assert.ok(!audit.some((call) => call.transportError), 'Extraction transport error');
    if (verbatim) assert.equal(audit.length, 0, 'Unexpected model call on raw input');
    else assert.ok(audit.length >= writes.length, 'Missing native model call');
    console.log('Mem0 ingestion ' + rows.length + '/' + protocol.cases);
  }
  await writeFile(
    output,
    JSON.stringify(
      { casesSha256: hash(input), version: pkg.version, ...(verbatim && { verbatim }), rows },
      null,
      2,
    ) + '\n',
    { flag: 'wx' },
  );
} finally {
  proxy.closeAllConnections();
  proxy.close();
}
