import { channel } from 'node:diagnostics_channel';

const operationChannel = channel('dsh-mind-mem.operation');
export function measure<T>(
  operation: 'open' | 'prepare' | 'primary' | 'write' | 'forget' | 'select',
  run: () => T,
): T {
  if (!operationChannel.hasSubscribers) return run();
  const start = performance.now();
  const finish = (outcome: 'ok' | 'error') =>
    operationChannel.publish({ operation, outcome, durationMs: performance.now() - start });
  try {
    const result = run();
    if (result instanceof Promise)
      return result.then(
        (value) => {
          finish('ok');
          return value;
        },
        (error) => {
          finish('error');
          throw error;
        },
      ) as T;
    finish('ok');
    return result;
  } catch (error) {
    finish('error');
    throw error;
  }
}
