import * as z from 'zod/v4';
import dotenv from 'dotenv';
import { Octokit } from 'octokit';
import { getRequestSessionId, USER_SESSION_IDLE_TIMEOUT_MS } from '../../common/request-session.js';

dotenv.config();

export const githubQuerySchema = z.object({
    code: z.string().optional(),
    state: z.string().optional()
});

export const githubTokenResponseSchema = z.object({
    access_token: z.string().optional(),
    error: z.string().optional(),
    error_description: z.string().optional()
});

export const githubOAuthConfig = {
    homepageUrl: process.env.GITHUB_HOMEPAGE_URL ?? 'http://localhost:5173',
    callbackUrl: process.env.GITHUB_CALLBACK_URL ?? 'http://localhost:5173/callback',
    clientId: process.env.GITHUB_CLIENT_ID,
    clientSecret: process.env.GITHUB_CLIENT_SECRET,
    scope: process.env.GITHUB_OAUTH_SCOPE ?? 'read:user user:email repo'
};

type GithubSession = {
    accessToken: string | undefined;
    pendingStates: Map<string, number>;
    lastAccessedAt: number;
};

const githubSessions = new Map<string, GithubSession>();
const oauthStateLifetimeMs = 10 * 60 * 1_000;

function getGithubSession(): GithubSession {
    const now = Date.now();
    for (const [sessionId, session] of githubSessions) {
        if (now - session.lastAccessedAt > USER_SESSION_IDLE_TIMEOUT_MS) {
            githubSessions.delete(sessionId);
        }
    }

    const requestSessionId = getRequestSessionId();
    let session = githubSessions.get(requestSessionId);
    if (!session) {
        session = { accessToken: undefined, pendingStates: new Map(), lastAccessedAt: now };
        githubSessions.set(requestSessionId, session);
    }
    session.lastAccessedAt = now;
    return session;
}

export function addPendingGithubState(state: string): void {
    const session = getGithubSession();
    const now = Date.now();
    for (const [pendingState, expiresAt] of session.pendingStates) {
        if (expiresAt <= now) session.pendingStates.delete(pendingState);
    }
    session.pendingStates.set(state, now + oauthStateLifetimeMs);
}

export function consumePendingGithubState(state: string): boolean {
    const session = getGithubSession();
    const expiresAt = session.pendingStates.get(state);
    session.pendingStates.delete(state);
    return expiresAt !== undefined && expiresAt > Date.now();
}

export function requireGithubCredentials(): { clientId: string; clientSecret: string } {
    if (!githubOAuthConfig.clientId || !githubOAuthConfig.clientSecret) {
        throw new Error('GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET must be configured.');
    }

    return {
        clientId: githubOAuthConfig.clientId,
        clientSecret: githubOAuthConfig.clientSecret
    };
}

export function setGithubAccessToken(token: string): void {
    getGithubSession().accessToken = token;
}

export function getGithubAccessToken(): string {
    const accessToken = getGithubSession().accessToken;
    if (!accessToken) {
        throw new Error('GitHub is not connected. Start the OAuth flow first.');
    }

    return accessToken;
}

export function clearGithubAccessToken(): void {
    const session = getGithubSession();
    session.accessToken = undefined;
    session.pendingStates.clear();
}

export function getGithubClient(): Octokit {
    return new Octokit({ auth: getGithubAccessToken() });
}
