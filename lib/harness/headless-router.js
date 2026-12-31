import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { hostRoot, localCommand, memoryStartup, privateInputs, } from './command-scope.js';
export const name = 'mindmem-headless-router';
export const inject = ['agents', 'sessions', 'commands', 'agentDefaultModel', 'headlessStartup'];
async function run(ctx, config) {
    await ctx.get('loader')?.await();
    const root = hostRoot(ctx);
    await memoryStartup.get(root);
    const sensitive = privateInputs.get(root);
    if (process.env.MINDMEM_DESKTOP === '1') {
        if (!sensitive || config.task !== '-' || config.sessionId || process.stdin.isTTY)
            throw Error('Desktop memory requires a dedicated dual-store process');
        const { createInterface } = await import('node:readline');
        const agent = await openAgent(ctx, config);
        const current = () => privateInputs.get(root) === sensitive && ctx.fiber?.uid !== null && !memoryStartup.has(root);
        if (!current())
            throw Error('Desktop memory generation expired');
        const lines = createInterface({ input: process.stdin, terminal: false, historySize: 0 });
        ctx.effect(() => () => lines.close());
        process.stdout.write('{"ready":true}\n');
        try {
            for await (const line of lines) {
                // Never send desktop input to the model or a replacement generation.
                if (!current())
                    break;
                const input = JSON.parse(line);
                if (typeof input !== 'string' || input.length > 16384 || /[\r\n\0]/.test(input))
                    break;
                const reply = await execute(ctx, agent, '/mindmem ' + input);
                if (!current())
                    break;
                process.stdout.write(JSON.stringify(reply) + '\n');
            }
        }
        catch {
            throw Error('Desktop command failed');
        }
        finally {
            lines.close();
        }
        ctx.get('appExit')(0);
        return;
    }
    if (process.env.MINDMEM_DUAL === '1' && !sensitive)
        throw Error('Private chat requires a loaded dual-store profile');
    let task = config.task;
    if (task === undefined || task === '-') {
        const input = [];
        for await (const chunk of process.stdin)
            input.push(chunk);
        task = Buffer.concat(input).toString('utf8');
    }
    // Route private input before the official runner records an inbox event.
    const command = /^\/mindmem(?:\s|$)/iu.test(task.trimStart());
    if (!command && sensitive?.(task))
        task = '/mindmem ' + task.trim();
    else if (!command) {
        // Resolve the runner from this DSH installation, including its own
        // dependency graph. Normal tasks use exactly the official implementation.
        const require = createRequire(ctx.get('profileContext').installAnchor);
        const entry = require.resolve('@deepseek-ai/dsh-headless');
        const official = await import(pathToFileURL(entry).href);
        official.apply(ctx, { ...config, task });
        return;
    }
    const { kind, text } = await execute(ctx, await openAgent(ctx, config), task.trim());
    process.stdout.write((config.json ? JSON.stringify({ type: 'command', kind, text }) : (text ?? '')) + '\n');
    ctx.get('appExit')(kind === 'success' ? 0 : 1);
}
async function openAgent(ctx, config) {
    const fs = ctx.get('fs');
    const cwd = fs ? fs.processPath(await fs.resolve('.')) : process.cwd();
    const agents = ctx.get('agents');
    let agent;
    if (config.sessionId) {
        const observation = await ctx
            .get('sessionQuery')
            .observeSession(config.sessionId);
        try {
            const h = observation.header;
            if (h.cwd !== cwd ||
                h.origin === 'subagent' ||
                h.agentPreset ||
                observation.events.some((e) => e.type === 'agent-preset/selected')) {
                throw new Error('Session workspace, origin or preset is incompatible with this headless command.');
            }
            ({ agent } = await agents.resume({ resumeSessionId: config.sessionId }));
        }
        finally {
            observation[Symbol.dispose]();
        }
    }
    else {
        ({ agent } = await agents.create({
            sessionId: ('session-' + randomUUID()),
            meta: { cwd },
        }));
    }
    return agent;
}
async function execute(ctx, agent, line) {
    const output = { agent, signal: new AbortController().signal };
    try {
        const receipt = await localCommand.run(output, () => ctx.get('commands').execute(agent, line, [], output.signal));
        if (!receipt)
            throw new Error('The /mindmem command is unavailable. Install dsh-mind-mem-plugin in this profile.');
        await ctx.get('sessions').flush(agent.session);
        const { kind } = receipt.result;
        const text = output.commandId && output.commandId === receipt.commandId
            ? output.text
            : receipt.result.text;
        return { kind, text };
    }
    finally {
        output.text = undefined;
    }
}
export function apply(ctx, config) {
    run(ctx, config).catch((error) => {
        process.stderr.write('dsh-mind-mem-plugin: ' + error.message + '\n');
        ctx.get('appExit')(1);
    });
}
