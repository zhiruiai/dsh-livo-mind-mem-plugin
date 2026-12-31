import { createSecretKey } from 'node:crypto';
import { workerData } from 'node:worker_threads';
import { unlockKeys } from './keys.js';
// Private worker entry. No inherited preloads, DSH context or database connections.
const { envelope, port, password: bytes, } = workerData;
const password = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
try {
    const { key, storeId, recoveryRecipient } = await unlockKeys(envelope, 'vault', 'live', undefined, password);
    try {
        port.postMessage({
            storeId,
            recoveryRecipient,
            handle: createSecretKey(key),
        });
    }
    finally {
        key.fill(0);
    }
}
finally {
    password.fill(0);
    port.close();
}
