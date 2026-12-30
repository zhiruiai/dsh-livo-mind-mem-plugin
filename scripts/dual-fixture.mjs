// Exercise DSH's native Messages transport on loopback. Capture synthetic JSON
// bodies in memory only, including planner and session-title requests.
import { once } from 'node:events';
import { createServer } from 'node:http';

export async function modelFixture(answer = '已收到。') {
  const requests = [];
  let failure;
  const server = createServer(async (req, res) => {
    try {
      if (req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(
          JSON.stringify({
            data: [{ id: 'deepseek-flash', type: 'model', display_name: 'Fixture' }],
          }),
        );
      }
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString());
      requests.push(body);
      const text = typeof answer === 'function' ? answer(body) : answer;
      const message = {
        id: 'msg-' + requests.length,
        role: 'assistant',
        type: 'message',
        content: [],
        model: body.model,
        stop_reason: null,
        usage: { input_tokens: 10, output_tokens: 0 },
      };
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const send = (type, fields) =>
        res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...fields }) + '\n\n');
      send('message_start', { message });
      send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
      send('content_block_delta', { index: 0, delta: { type: 'text_delta', text } });
      send('content_block_stop', { index: 0 });
      send('message_delta', {
        delta: { stop_reason: 'end_turn', stop_sequence: null },
        usage: { output_tokens: 10 },
      });
      send('message_stop');
      res.end();
    } catch {
      failure = new Error('Failed to process synthetic DSH request');
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    env: {
      DEEPSEEK_API_KEY: 'fixture-only',
      DEEPSEEK_BASE_URL: 'http://127.0.0.1:' + server.address().port,
    },
    requests,
    async close() {
      await new Promise((done) => server.close(done));
      if (failure) throw failure;
    },
  };
}
