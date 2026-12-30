// --import in the DSH process. Do not await here: the host can boot concurrently.
import { isMainThread } from 'node:worker_threads';
import { measure } from '../harness/diagnostics.js';
import { prepareVault } from './protected.js';
const path = process.env.MINDMEM_START_VAULT;
if (isMainThread && path) {
    delete process.env.MINDMEM_START_VAULT;
    // Linux device credentials require async I/O. Resolve the hybrid provider
    // concurrently. unlockKeys still awaits it and handles any load failure.
    if (process.platform === 'linux')
        void import('age-encryption').catch(() => { });
    // The normal DSH open awaits the same result and reports any failure.
    void measure('prepare', () => prepareVault(path)).catch(() => { });
}
