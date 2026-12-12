import { DEFAULT_MCP_URL } from './clients/mcp-config'

export type OAuthProvider = 'github' | 'google'

type OAuthResponse = Record<string, unknown>
type OAuthAction = 'start' | 'callback' | 'status' | 'disconnect'

const mcpEndpoint = new URL(DEFAULT_MCP_URL)
const authBasePath = mcpEndpoint.pathname.replace(/\/(?:github-mcp|mcp)\/?$/, '').replace(/\/$/, '')
const authBaseUrl = `${mcpEndpoint.origin}${authBasePath}`

function isOAuthResponse(value: unknown): value is OAuthResponse {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function requestAuthEndpoint(
  provider: OAuthProvider,
  action: OAuthAction,
  init?: RequestInit,
): Promise<OAuthResponse> {
  const response = await fetch(`${authBaseUrl}/auth/${provider}/${action}`, {
    ...init,
    credentials: 'include',
  })

  let result: unknown
  try {
    result = await response.json()
  } catch {
    throw new Error('The authentication service returned an invalid response.')
  }

  if (!isOAuthResponse(result)) {
    throw new Error('The authentication service returned an invalid response.')
  }

  if (!response.ok) {
    throw new Error(typeof result.error === 'string' ? result.error : 'The authentication request failed.')
  }
  return result
}

export async function startOAuth(provider: OAuthProvider): Promise<string> {
  const result = await requestAuthEndpoint(provider, 'start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (typeof result.authorizationUrl !== 'string') {
    throw new Error('The authentication service did not return an authorization URL.')
  }
  return result.authorizationUrl
}

export async function completeOAuthCallback(provider: OAuthProvider, code: string, state: string): Promise<void> {
  await requestAuthEndpoint(provider, 'callback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, state }),
  })
}

export async function getOAuthStatus(provider: OAuthProvider): Promise<{ connected: boolean }> {
  const result = await requestAuthEndpoint(provider, 'status')
  if (typeof result.connected !== 'boolean') {
    throw new Error('The authentication service returned an invalid connection status.')
  }
  return { connected: result.connected }
}

export async function disconnectOAuth(provider: OAuthProvider): Promise<void> {
  await requestAuthEndpoint(provider, 'disconnect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  })
}
