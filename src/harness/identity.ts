import { createHash } from 'node:crypto';
import { userInfo } from 'node:os';
import { resolve } from 'node:path';
import type { ProfileContext } from '@deepseek-ai/dsh-app-boot';
import type { Session } from '@deepseek-ai/dsh-session';
import type { Config } from './config.js';

export const digest = (parts: readonly string[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const scopedPath = (path: string) =>
  process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);
// The Harness authenticates message provenance. Chat text and provider-produced
// context never choose the principal, workspace, role or audience.
export function isPrivateSession(
  profile: ProfileContext | undefined,
  config: Config,
  message: { source: object },
) {
  return Boolean(
    config.userId ||
      (profile?.startedBundles?.includes('@deepseek-ai/dsh-headless') &&
        !('rpcId' in message.source)),
  );
}

export function identity(
  profile: ProfileContext | undefined,
  config: Config,
  session: Session,
  message: { source: object },
) {
  const header = session.header;
  if (!session.id || header.origin === 'subagent' || (header.delegationDepth ?? 0) > 0) return;
  const workspace = header.cwd ? scopedPath(header.cwd) : 'session:' + session.id;
  let principal = ['session', session.id];
  if (config.userId) principal = ['configured-user', config.userId];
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
