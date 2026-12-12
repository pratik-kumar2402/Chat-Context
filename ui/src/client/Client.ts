import { GitHubMcpClient } from './clients/github-mcp-client'
import { GoogleDriveMcpClient } from './clients/google-drive-mcp-client'
import { DEFAULT_MCP_URL } from './clients/mcp-config'

export type McpClientType = 'github' | 'google-drive'

export function createMcpClient(): GitHubMcpClient
export function createMcpClient(type: 'github', endpoint?: string): GitHubMcpClient
export function createMcpClient(type: 'google-drive', endpoint?: string): GoogleDriveMcpClient
export function createMcpClient(type?: McpClientType, endpoint?: string) {
	if (type === 'google-drive') return new GoogleDriveMcpClient(endpoint)
	return new GitHubMcpClient(endpoint)
}

export async function createGitHubMcpClient(endpoint = DEFAULT_MCP_URL) {
	const mcpClient = new GitHubMcpClient(endpoint)
	await mcpClient.connect()
	return mcpClient
}

export async function createGoogleDriveMcpClient(endpoint = DEFAULT_MCP_URL) {
	const mcpClient = new GoogleDriveMcpClient(endpoint)
	await mcpClient.connect()
	return mcpClient
}

export { GitHubMcpClient, GoogleDriveMcpClient }