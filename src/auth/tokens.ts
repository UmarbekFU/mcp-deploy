import crypto from 'crypto'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
const ALPHABET_LEN = ALPHABET.length                               // 62
const MAX_BYTE = Math.floor(256 / ALPHABET_LEN) * ALPHABET_LEN    // 248 — eliminates modulo bias

/** Generates a cryptographically unbiased API key: mcp_<43 base62 chars> (~256 bits entropy) */
export function generateApiKey(): string {
  let key = 'mcp_'
  while (key.length < 4 + 43) {
    const byte = crypto.randomBytes(1)[0]!
    if (byte < MAX_BYTE) key += ALPHABET[byte % ALPHABET_LEN]
    // Reject bytes ≥ 248 and resample — eliminates bias
  }
  return key
}

/** Validates API key format */
export function isValidApiKey(key: string): boolean {
  return /^mcp_[A-Za-z0-9]{43}$/.test(key)
}
