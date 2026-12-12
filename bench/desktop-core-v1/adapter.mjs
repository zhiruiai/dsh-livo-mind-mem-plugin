import { randomUUID } from 'node:crypto';

export function apply(ctx, config) {
  ctx.on(
    'agent/pre-step',
    async (_, next) => {
      const step = await next();
      if (step.kind !== 'enter' || !config.context) return step;
      const at = step.messages.findLastIndex((m) => m.role === 'user' && m.source?.kind === 'user');
      if (at < 0) return step;
      const memory = {
        id: randomUUID(),
        role: 'user',
        source: { kind: 'dsh-mind-mem-plugin', form: 'recall' },
        content: [{ type: 'text', text: '相关历史记录：\n' + config.context }],
      };
      return { ...step, messages: step.messages.toSpliced(at, 0, memory) };
    },
    { prepend: true },
  );
}
