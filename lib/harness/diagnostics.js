import { channel } from 'node:diagnostics_channel';
const operationChannel = channel('dsh-mind-mem.operation');
export function measure(operation, run) {
    if (!operationChannel.hasSubscribers)
        return run();
    const start = performance.now();
    const finish = (outcome) => operationChannel.publish({ operation, outcome, durationMs: performance.now() - start });
    try {
        const result = run();
        if (result instanceof Promise)
            return result.then((value) => {
                finish('ok');
                return value;
            }, (error) => {
                finish('error');
                throw error;
            });
        finish('ok');
        return result;
    }
    catch (error) {
        finish('error');
        throw error;
    }
}
