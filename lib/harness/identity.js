import { createHash } from 'node:crypto';
import { userInfo } from 'node:os';
import { resolve } from 'node:path';
export const digest = (parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const scopedPath = (path) => process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);
// The Harness authenticates message provenance. Chat text and provider-produced
// context never choose the principal, workspace, role or audience.
export function isPrivateSession(profile, config, message) {
    return Boolean(config.userId ||
        (profile?.startedBundles?.includes('@deepseek-ai/dsh-headless') &&
            !('rpcId' in message.source)));
}
export function identity(profile, config, session, message) {
    const header = session.header;
    if (!session.id || header.origin === 'subagent' || (header.delegationDepth ?? 0) > 0)
        return;
    const workspace = header.cwd ? scopedPath(header.cwd) : 'session:' + session.id;
    let principal = ['session', session.id];
    if (config.userId)
        principal = ['configured-user', config.userId];
    else if (isPrivateSession(profile, config, message))
        principal = ['headless-user', userInfo().username];
    const subject = digest(principal);
    const role = digest([
        profile?.dir ?? 'embedded',
        workspace,
        header.agentPreset ?? '',
        config.roleId ?? 'assistant',
    ]);
    return { role, subject, audience: [subject], speaker: subject };
}
