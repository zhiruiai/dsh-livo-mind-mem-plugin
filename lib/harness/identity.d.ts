import type { ProfileContext } from '@deepseek-ai/dsh-app-boot';
import type { Session } from '@deepseek-ai/dsh-session';
import type { Config } from './config.js';
export declare const digest: (parts: readonly string[]) => string;
export declare function isPrivateSession(profile: ProfileContext | undefined, config: Config, message: {
    source: object;
}): boolean;
export declare function identity(profile: ProfileContext | undefined, config: Config, session: Session, message: {
    source: object;
}): {
    role: string;
    subject: string;
    audience: string[];
    speaker: string;
} | undefined;
