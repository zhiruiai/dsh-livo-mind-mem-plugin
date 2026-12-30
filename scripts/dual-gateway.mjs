// Opt-in acceptance test. Only the relay knows the upstream credential.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { readPrivateLine } from '../lib/memory/passphrase.js';
import { gatewayBaseUrl } from './gateway-config.cjs';

export async function liveGateway(clean) {
  const url = gatewayBaseUrl() + '/chat/completions';
  const model = process.env.SODU_MODEL;
  assert(model, 'Set SODU_MODEL');
  const key = process.env.SODU_API_KEY
    ? Buffer.from(process.env.SODU_API_KEY)
    : await readPrivateLine('Temporary model credential');
  assert(key.length);
  const token = randomUUID(),
    requests = [],
    answers = [];
  let failure;
  const server = createServer(async (req, res) => {
    if (
      req.headers.authorization !== 'Bearer ' + token ||
      req.method !== 'POST' ||
      req.url !== '/v1/chat/completions'
    ) {
      res.writeHead(403).end();
      return;
    }
    try {
      const parts = [];
      for await (const chunk of req) parts.push(chunk);
      const body = JSON.parse(Buffer.concat(parts).toString());
      requests.push(body);
      assert(body.model === model && body.messages?.length);
      const payload = JSON.stringify(body, (_, v) =>
        typeof v === 'string'
          ? v.replaceAll(homedir(), '~').replaceAll(homedir().replaceAll('\\', '/'), '~')
          : v,
      );
      clean(payload, 'outgoing model request');
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(45000),
        headers: { Authorization: 'Bearer ' + key.toString(), 'Content-Type': 'application/json' },
        body: payload,
      });
      assert(response.ok, 'Gateway HTTP ' + response.status);
      const data = Buffer.from(await response.arrayBuffer());
      const text = data.toString();
      const content = body.stream
        ? text
            .split(/\r?\n/)
            .filter((line) => /^data:\s*\{/.test(line))
            .map((line) => JSON.parse(line.slice(5)).choices?.[0]?.delta?.content)
            .join('')
        : JSON.parse(text).choices?.[0]?.message?.content;
      answers.push(content);
      res.writeHead(200, { 'Content-Type': response.headers.get('content-type') }).end(data);
    } catch (error) {
      failure ??= error instanceof assert.AssertionError ? error : Error('Model request failed');
      res.writeHead(400).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseURL = 'http://127.0.0.1:' + server.address().port + '/v1';
  const provider = 'mindmem-test';
  const disabled = [
    'session-title-llm',
    'tool-plugin-manager',
    'tool-working-directory',
    'tool-bash',
    'tool-pwsh',
    'tool-jobs',
    'tool-fs',
    'tool-fs-search',
    'agent-instructions',
    'skill-filesystem',
    'tool-skill',
    'plan-mode',
    'tool-subagent-control',
    'tool-subagent',
    'tool-subagent-fork',
    'tool-workflow',
    'tool-todo',
    'tool-goal',
    'tool-web',
  ];
  return {
    env: {
      MINDMEM_TEST_TOKEN: token,
      DEEPSEEK_API_KEY: 'fixture-only',
      DEEPSEEK_BASE_URL: 'http://127.0.0.1:1',
    },
    patch: [
      {
        id: 'llm-pi-ai',
        config: {
          providers: {
            [provider]: {
              api: 'openai-completions',
              baseURL,
              apiKeyEnv: 'MINDMEM_TEST_TOKEN',
              models: [{ id: model, name: model, contextWindow: 32768, maxTokens: 2048 }],
            },
          },
        },
      },
      { id: 'agent-default-model', config: { provider, model } },
      ...disabled.map((id) => ({ id, disabled: true })),
    ],
    requests,
    answers,
    async close() {
      await new Promise((done) => server.close(done));
      key.fill(0);
      if (failure) throw failure;
    },
  };
}
