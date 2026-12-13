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
  html_url?: string
  content: string
}

export type SourceCitation = {
  repositoryFullName?: string
  filePath?: string
  chunkIndex?: number
  sourceType?: 'github' | 'google-drive' | 'local'
  sourceUrl?: string
}

function isSourceCitation(value: unknown): value is SourceCitation {
  if (typeof value !== 'object' || value === null) return false
  const citation = value as Record<string, unknown>
  const hasValidChunkIndex = citation.chunkIndex === undefined
    || (typeof citation.chunkIndex === 'number'
      && Number.isInteger(citation.chunkIndex)
      && citation.chunkIndex >= 0)
  const hasValidSourceType = citation.sourceType === undefined
    || citation.sourceType === 'github'
    || citation.sourceType === 'google-drive'
    || citation.sourceType === 'local'

  return hasValidChunkIndex
    && hasValidSourceType
    && (citation.repositoryFullName === undefined || typeof citation.repositoryFullName === 'string')
    && (citation.filePath === undefined || typeof citation.filePath === 'string')
    && (citation.sourceUrl === undefined || typeof citation.sourceUrl === 'string')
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

  async ingestFileContext(repositoryFullName: string, filePath: string, content: string, sourceUrl?: string) {
    const result = await this.callTool('ingest_github_file_context', {
      repositoryFullName,
      filePath,
      content,
      ...(sourceUrl ? { sourceUrl } : {}),
    })
    return this.parseTextResult<{ status: string; chunks: number; filePath: string }>(result.content)
  }

  async askLocalModel(query: string) {
    const result = await this.callTool('ask_local_model', { query }, { timeoutMs: MCP_REQUEST_TIMEOUT_MS })
    const parsed = this.parseTextResult<unknown>(result.content)
    if (
      typeof parsed !== 'object'
      || parsed === null
      || !('answer' in parsed)
      || typeof parsed.answer !== 'string'
      || !('sources' in parsed)
      || !Array.isArray(parsed.sources)
      || !parsed.sources.every(isSourceCitation)
    ) {
      throw new Error('The MCP server returned an invalid chat response.')
    }

    return { answer: parsed.answer, sources: parsed.sources }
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
