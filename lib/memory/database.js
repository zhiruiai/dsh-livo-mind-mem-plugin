import { lstatSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
export const suffix = '.sealed';
export function envelopeFor(path) {
    const name = path + suffix;
    const stat = lstatSync(name, { throwIfNoEntry: false });
    if (!stat)
        return;
    if (!stat.isFile() || stat.size < 1 || stat.size > 65536)
        throw Error('Invalid key envelope');
    return readFileSync(name, 'utf8');
}
export function openPlain(path, policy) {
    if (policy !== undefined && policy?.mode !== 'off')
        throw Error('Use MemoryEngine.open with a provisioned encrypted database');
    const file = path instanceof URL ? fileURLToPath(path) : String(path);
    if (file !== ':memory:' && envelopeFor(file) !== undefined)
        throw Error('Encrypted memory requires its configured protection mode');
    return new DatabaseSync(path);
}
