import { BaseMcpClient } from './base-mcp-client'
import { DEFAULT_MCP_URL, MCP_REQUEST_TIMEOUT_MS } from './mcp-config'

export type GitHubRepository = {
  id: number
  name: string
  full_name: string
  private: boolean
  html_url: string
}

export type GitHubAllowedFile = {
  name: string
  path: string
  sha: string
  html_url: string
  type: 'file'
}

export type GitHubFileContext = {
  name: string
  path: string
  repositoryFullName: string
  content: string
}

export class GitHubMcpClient extends BaseMcpClient {
  constructor(endpoint = DEFAULT_MCP_URL) {
    super('context-chat-github', endpoint)
  }

  async listRepositories() {
    const result = await this.callTool('list_all_github_repositories')
    return this.parseTextResult<GitHubRepository[]>(result.content)
  }

  async listAllowedFiles(repositoryFullName: string) {
    const result = await this.callTool('list_allowed_github_files', { repositoryFullName })
    return this.parseTextResult<GitHubAllowedFile[]>(result.content)
  }

  async getFileContext(repositoryFullName: string, filePath: string) {
    const result = await this.callTool('get_github_file_context', { repositoryFullName, filePath })
    return this.parseTextResult<GitHubFileContext>(result.content)
  }

  async ingestFileContext(repositoryFullName: string, filePath: string, content: string) {
    const result = await this.callTool('ingest_github_file_context', { repositoryFullName, filePath, content })
    return this.parseTextResult<{ status: string; chunks: number; filePath: string }>(result.content)
  }

  async askLocalModel(query: string) {
    const result = await this.callTool('ask_local_model', { query }, { timeoutMs: MCP_REQUEST_TIMEOUT_MS })
    return this.parseTextResult<{ answer: string; sources: unknown[] }>(result.content)
  }

  private parseTextResult<T>(content: unknown): T {
    if (!Array.isArray(content)) {
      throw new Error('The MCP server returned an invalid response.')
    }

    const textContent = content.find(
      (item): item is { type: 'text'; text: string } =>
        typeof item === 'object' && item !== null && 'type' in item && item.type === 'text' && 'text' in item && typeof item.text === 'string',
    )

    if (!textContent) {
      throw new Error('The MCP server returned no text data.')
    }

    return JSON.parse(textContent.text) as T
  }
}
