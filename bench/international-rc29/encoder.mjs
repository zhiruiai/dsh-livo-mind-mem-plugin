import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { Tokenizer } from '@huggingface/tokenizers';
import * as ort from 'onnxruntime-node';
import { checked, hash, work, sha256 } from './data.mjs';

export const model = 'bge-small-en-v1.5';
export const baseURL = 'http://127.0.0.1:1/v1';
const tokenizer = new Tokenizer(JSON.parse(checked('tokenizer.json')), {});
const encoder = await ort.InferenceSession.create(checked('bge.onnx'), {
  executionProviders: ['cpu'],
  intraOpNumThreads: 1,
  interOpNumThreads: 1,
});
const db = new DatabaseSync(join(work, 'embeddings.sqlite'), { timeout: 30000 });
db.exec(
  'PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; CREATE TABLE IF NOT EXISTS vectors (k TEXT PRIMARY KEY, v BLOB NOT NULL)',
);
const get = db.prepare('SELECT v FROM vectors WHERE k=?');
const put = db.prepare('INSERT OR IGNORE INTO vectors VALUES (?,?)');
// Always run one text at a time. Dynamic quantization would otherwise depend on
// the batch supplied by the SDK. Cache raw CLS, never labels or retrieval results.
async function embed(text) {
  const key = hash(sha256['bge.onnx'] + sha256['tokenizer.json'] + text);
  const cached = get.get(key);
  let cls;
  if (cached) {
    cls = new Float32Array(
      cached.v.buffer.slice(cached.v.byteOffset, cached.v.byteOffset + cached.v.byteLength),
    );
  } else {
    let { ids } = tokenizer.encode(text, { add_special_tokens: true });
    if (ids.length > 512) ids = [...ids.slice(0, 511), ids.at(-1)];
    const tensor = (values) => new ort.Tensor('int64', values, [1, ids.length]);
    const result = await encoder.run({
      input_ids: tensor(BigInt64Array.from(ids, BigInt)),
      attention_mask: tensor(new BigInt64Array(ids.length).fill(1n)),
      token_type_ids: tensor(new BigInt64Array(ids.length)),
    });
    cls = result.last_hidden_state.data.slice(0, 384);
    put.run(key, new Uint8Array(cls.buffer));
  }
  const norm = Math.hypot(...cls);
  assert(cls.length === 384 && Number.isFinite(norm) && norm > 0);
  return Array.from(cls, (x) => x / norm);
}

// Both actual clients run unmodified, including Mem0's own OpenAI adapter.
// The process has no network fallback. Flag even SDK-swallowed errors.
let failure;
export let requested = 0;
export function checkEncoder() {
  if (failure) throw failure;
}
globalThis.fetch = async (url, options) => {
  try {
    assert.equal(String(url), baseURL + '/embeddings');
    options.signal?.throwIfAborted();
    const body = JSON.parse(options.body);
    assert.equal(body.model, model);
    const data = [];
    for (const text of Array.isArray(body.input) ? body.input : [body.input]) {
      data.push({ object: 'embedding', index: data.length, embedding: await embed(text) });
      requested++;
    }
    options.signal?.throwIfAborted();
    return Response.json({ object: 'list', model, data });
  } catch (error) {
    failure = error;
    throw error;
  }
};
