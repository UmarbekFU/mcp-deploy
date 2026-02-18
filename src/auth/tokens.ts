import crypto from 'crypto'

/** Generates a secure random API key in the format: mcp_<base62> */
export function generateApiKey(): string {
  const bytes = crypto.randomBytes(32)
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  let key = 'mcp_'
  for (const byte of bytes) {
    key += chars[byte % chars.length]
  }
  return key
}

/** Validates an API key format */
export function isValidApiKey(key: string): boolean {
  return /^mcp_[A-Za-z0-9]{32,}$/.test(key)
}
