// Mem0 transport and DSH evidence adapter for the existing two-world fixture.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function mem0Control(home, root, mode) {
  assert(['raw', 'infer'].includes(mode));
  const pkg = 'dsh-benchmark-memory';
  const dir = join(home, 'profiles', 'headless', 'node_modules', pkg);
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, 'package.json'),
    JSON.stringify({ name: pkg, type: 'module', main: 'index.mjs' }),
  );
  await writeFile(
    join(dir, 'index.mjs'),
    `import {randomUUID} from 'node:crypto';
export function apply(ctx, config) {
  ctx.on('agent/pre-step', async (_,next)=>{
    const step=await next();
    if(step.kind!=='enter'||!config.text)return step;
    const at=step.messages.findLastIndex(m=>m.role==='user'&&m.source?.kind==='user');
    if(at<0)return step;
    const memory={id:randomUUID(),role:'user',source:{kind:'dsh-mind-mem-plugin',form:'recall'},content:[{type:'text',text:config.text}]};
    return {...step,messages:step.messages.toSpliced(at,0,memory)};
  },{prepend:true});
}`,
  );
  process.env.MEM0_DIR = root;
  process.env.MEM0_TELEMETRY = 'false';
  assert.equal(
    JSON.parse(await readFile(new URL('../node_modules/mem0ai/package.json', import.meta.url)))
      .version,
    '3.3.1',
  );
  const { Memory } = await import('mem0ai/oss');
  const memory = new Memory({
    llm: {
      provider: 'openai',
      config: {
        baseURL: 'http://127.0.0.1:19945/v1',
        model: 'qwen-1.5b',
        apiKey: 'local',
        timeout: 180000,
      },
    },
    embedder: {
      provider: 'openai',
      config: {
        baseURL: 'http://127.0.0.1:19872/v1',
        model: 'bge-small-zh-v1.5',
        apiKey: 'local',
        embeddingDims: 512,
      },
    },
    vectorStore: { provider: 'memory', config: { dimension: 512, dbPath: ':memory:' } },
    historyDbPath: ':memory:',
  });
  return async function turn(cwd, world, name, prompt, ask) {
    const filter = { user_id: world };
    if (name === 'record') {
      const added = await memory.add([{ role: 'user', content: prompt }], {
        infer: mode === 'infer',
        userId: world,
        metadata: { scene: world },
      });
      return { stdout: await ask(), audit: { added: added.results.length } };
    }
    if (name === 'erase') {
      const all = await memory.getAll({ filters: filter, topK: 100 });
      assert(all.results.every((r) => r.metadata.scene === world));
      for (const r of all.results) await memory.delete(r.id);
      const remaining = (await memory.getAll({ filters: filter, topK: 100 })).results.length;
      assert.equal(remaining, 0);
      return {
        stdout: 'Erased ' + all.results.length + ' memory record(s).',
        audit: { nativeDeleteCalls: all.results.length, remaining },
      };
    }
    const found = await memory.search(prompt, { topK: 2, filters: filter });
    assert(found.results.every((r) => r.metadata.scene === world));
    const evidence = found.results.map((r) => r.memory);
    const text = evidence.length
      ? '相关历史记录：\n' + evidence.join('\n')
      : '本次没有找到可核对的个人记录。请结合当前会话回答。';
    const patch = join(cwd, 'evidence.json');
    await writeFile(
      patch,
      JSON.stringify([{ insert: [{ id: pkg, name: pkg, config: { text } }] }]),
    );
    return { stdout: await ask('--patch', patch), audit: { evidence } };
  };
}
