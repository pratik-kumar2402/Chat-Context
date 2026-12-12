import { randomBytes } from 'node:crypto';
import { addPendingGitHubState, githubOAuthConfig, requireGitHubCredentials } from '../common/github-oauth.js';

export function getGitHubAuthorizationUrl(): string {
    const { clientId } = requireGitHubCredentials();
    const state = randomBytes(24).toString('hex');
    addPendingGitHubState(state);

    const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: githubOAuthConfig.callbackUrl,
        scope: githubOAuthConfig.scope,
        state
    });

    return `https://github.com/login/oauth/authorize?${params.toString()}`;
}
