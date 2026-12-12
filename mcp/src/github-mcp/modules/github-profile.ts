import * as z from 'zod/v4';
import { getGitHubClient } from '../common/github-oauth.js';

export async function getGitHubProfile(): Promise<Record<string, unknown>> {
    const response = await getGitHubClient().rest.users.getAuthenticated();
    return z.record(z.string(), z.unknown()).parse(response.data);
}
