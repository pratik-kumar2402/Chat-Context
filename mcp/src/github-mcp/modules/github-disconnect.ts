import { clearGitHubAccessToken } from '../common/github-oauth.js';

export function disconnectGitHub(): string {
    clearGitHubAccessToken();
    return 'GitHub disconnected successfully.';
}
