// An exact-origin pass-through observer. Persist only the model alias, status,
// and whether the scored question's system instruction reached the provider.
const { appendFileSync } = require('node:fs');
const { join } = require('node:path');
const { gatewayBaseUrl } = require('../../scripts/gateway-config.cjs');
const completionEndpoint = gatewayBaseUrl() + '/chat/completions';
const original = globalThis.fetch;
globalThis.fetch = async function (input, init) {
  const url = typeof input === 'string' ? input : input.url ?? input.href;
  const response = await original.call(this, input, init);
  if (url === completionEndpoint) {
    const body = JSON.parse(init.body);
    const question = body.messages.some(m => m.role === 'system' && JSON.stringify(m.content).includes('只输出所选选项对应的一个大写字母'));
    appendFileSync(join(process.cwd(), 'gateway.jsonl'), JSON.stringify({ model: body.model, status: response.status, question }) + '\n');
  }
  return response;
};
