import type { Context } from '@deepseek-ai/cordis';
import type { Config } from '@deepseek-ai/dsh-headless';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { SessionId } from '@deepseek-ai/dsh-session';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { localCommandAgents, memoryStartup } from './command-scope.js';

export const name = 'mindmem-headless-router';
export const inject = ['agents', 'sessions', 'commands', 'agentDefaultModel', 'headlessStartup'];

async function run(ctx: Context, config: Config): Promise<void> {
  await ctx.get('loader')?.await();
  await memoryStartup.get(ctx.root);
  let task = config.task;
  if (task === undefined || task === '-') {
    const input = [];
    for await (const chunk of process.stdin) input.push(chunk);
    task = Buffer.concat(input).toString('utf8');
  }
  if (!/^\/mindmem(?:\s|$)/iu.test(task.trimStart())) {
    // Resolve the runner from this DSH installation, including its own
    // dependency graph. Normal tasks use exactly the official implementation.
    const require = createRequire(ctx.get('profileContext')!.installAnchor);
    const entry = require.resolve('@deepseek-ai/dsh-headless');
    const official = await import(pathToFileURL(entry).href);
    official.apply(ctx, { ...config, task });
    return;
  }
  const fs = ctx.get('fs');
  const cwd = fs ? fs.processPath(await fs.resolve('.')) : process.cwd();
  const agents = ctx.get('agents')!;
  let agent: Agent;
  if (config.sessionId) {
    const observation = await ctx
      .get('sessionQuery')!
      .observeSession(config.sessionId as SessionId);
    try {
      const h = observation.header;
      if (
        h.cwd !== cwd ||
        h.origin === 'subagent' ||
        h.agentPreset ||
        observation.events.some((e) => e.type === 'agent-preset/selected')
      ) {
        throw new Error(
          'Session workspace, origin or preset is incompatible with this headless command.',
        );
      }
      ({ agent } = await agents.resume({ resumeSessionId: config.sessionId as SessionId }));
    } finally {
      observation[Symbol.dispose]();
    }
  } else {
    ({ agent } = await agents.create({
      sessionId: ('session-' + randomUUID()) as SessionId,
      meta: { cwd },
    }));
  }
  localCommandAgents.add(agent);
  try {
    const receipt = await ctx
      .get('commands')!
      .execute(agent, task.trim(), [], new AbortController().signal);
    if (!receipt)
      throw new Error(
        'The /mindmem command is unavailable. Install dsh-mind-mem-plugin in this profile.',
      );
    await ctx.get('sessions')!.flush(agent.session);
    const { kind, text } = receipt.result;
    process.stdout.write(
      (config.json ? JSON.stringify({ type: 'command', kind, text }) : (text ?? '')) + '\n',
    );
    ctx.get('appExit')!(kind === 'success' ? 0 : 1);
  } finally {
    localCommandAgents.delete(agent);
  }
}

export function apply(ctx: Context, config: Config): void {
  run(ctx, config).catch((error) => {
    process.stderr.write('dsh-mind-mem-plugin: ' + error.message + '\n');
    ctx.get('appExit')!(1);
  });
}
