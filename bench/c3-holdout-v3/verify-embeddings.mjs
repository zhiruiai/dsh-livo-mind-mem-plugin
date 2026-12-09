import assert from 'node:assert/strict';

// Audit each response before exposing the original response to the client.
export async function verifyEmbeddings(response,requestBody,dimension) {
  assert(response.ok);
  const {input} = JSON.parse(requestBody);
  const count = typeof input === 'string' ? 1 : input.length;
  const {data} = await response.clone().json();
  assert(count > 0 && Array.isArray(data) && data.length === count);
  const indices = new Set();
  for (const row of data) {
    assert(Number.isInteger(row.index) && row.index >= 0 && row.index < count);
    assert(Array.isArray(row.embedding) && row.embedding.length === dimension);
    assert(row.embedding.every(Number.isFinite) && row.embedding.some(value => value !== 0));
    indices.add(row.index);
  }
  assert.equal(indices.size,count);
}
