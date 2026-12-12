export const DEFAULT_MCP_URL = import.meta.env.VITE_MCP_URL ?? 'http://localhost:3000/mcp'

function getBrowserUrl(value: string | undefined, fallbackPath: string): string {
  const fallbackUrl = new URL(fallbackPath, window.location.origin)
  if (value === undefined) return fallbackUrl.toString()

  try {
    return new URL(value, window.location.origin).toString()
  } catch {
    throw new Error('UI URL environment variables must be valid URLs.')
  }
}

export const HOMEPAGE_URL = getBrowserUrl(import.meta.env.VITE_HOMEPAGE_URL, '/')
export const GITHUB_CALLBACK_URL = getBrowserUrl(
  import.meta.env.VITE_GITHUB_CALLBACK_URL,
  '/callback/github',
)
export const GOOGLE_CALLBACK_URL = getBrowserUrl(
  import.meta.env.VITE_GOOGLE_CALLBACK_URL,
  '/callback/google',
)

export function getOAuthCallbackProvider(): 'github' | 'google' | undefined {
  const currentUrl = new URL(window.location.href)
  const callbackUrls = [
    { provider: 'github' as const, url: new URL(GITHUB_CALLBACK_URL) },
    { provider: 'google' as const, url: new URL(GOOGLE_CALLBACK_URL) },
  ]

  return callbackUrls.find(({ url }) =>
    currentUrl.origin === url.origin && currentUrl.pathname === url.pathname,
  )?.provider
}

const modelTimeoutSeconds = Number(import.meta.env.MODEL_TIMEOUT_SECONDS ?? '180')
if (!Number.isFinite(modelTimeoutSeconds) || modelTimeoutSeconds <= 0) {
  throw new Error('MODEL_TIMEOUT_SECONDS must be a positive number.')
}

export const MCP_REQUEST_TIMEOUT_MS = modelTimeoutSeconds * 1_000 + 60_000
