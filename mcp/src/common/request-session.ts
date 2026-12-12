import { randomBytes } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';

export const USER_SESSION_COOKIE_NAME = 'context_chat_session';
export const USER_SESSION_IDLE_TIMEOUT_MS = 30 * 24 * 60 * 60 * 1_000;

const requestSession = new AsyncLocalStorage<string>();
const sessionIdPattern = /^[A-Za-z0-9_-]{43}$/;

export function getOrCreateRequestSession(cookieHeader: string | undefined): {
    sessionId: string;
    isNew: boolean;
} {
    const cookie = cookieHeader
        ?.split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${USER_SESSION_COOKIE_NAME}=`));
    const storedSessionId = cookie?.slice(USER_SESSION_COOKIE_NAME.length + 1);
    if (storedSessionId && sessionIdPattern.test(storedSessionId)) {
        return { sessionId: storedSessionId, isNew: false };
    }

    return { sessionId: randomBytes(32).toString('base64url'), isNew: true };
}

export function runWithRequestSession<T>(sessionId: string, operation: () => T): T {
    return requestSession.run(sessionId, operation);
}

export function getRequestSessionId(): string {
    const sessionId = requestSession.getStore();
    if (!sessionId) {
        throw new Error('The request is not associated with a browser session.');
    }
    return sessionId;
}

export function createRequestSessionCookie(sessionId: string, secure: boolean): string {
    return `${USER_SESSION_COOKIE_NAME}=${sessionId}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}
