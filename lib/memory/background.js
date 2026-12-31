import { channel } from 'node:diagnostics_channel';
import { MessageChannel, Worker } from 'node:worker_threads';
// Only the password and encrypted envelope leave this module on a private channel.
// The open database, verification and one-use handoff stay in the host.
export function prepareKey(envelope, password) {
    const { port1, port2 } = new MessageChannel();
    const phase = channel('dsh-mind-mem.unlock');
    const worker = new Worker(new URL('./background-key.js', import.meta.url), {
        workerData: { envelope, port: port2, password },
        transferList: [port2, password.buffer],
        execArgv: [],
        env: {},
    });
    return new Promise((done, reject) => {
        const timeout = setTimeout(() => void worker.terminate(), 30000).unref();
        const fail = () => reject(Error('Cannot unlock memory key'));
        worker.once('error', fail);
        port1.once('close', () => {
            clearTimeout(timeout);
            fail();
        });
        port1.once('message', ({ handle, storeId, recoveryRecipient }) => {
            phase.publish('back');
            port1.close();
            done({ key: handle.export(), storeId, recoveryRecipient });
        });
        phase.publish('sent');
    });
}
