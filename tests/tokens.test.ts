import { describe, it, expect } from 'vitest'
import { generateApiKey, isValidApiKey } from '../src/auth/tokens.js'

describe('generateApiKey', () => {
  it('matches the expected format: mcp_ + 43 base62 chars', () => {
    const key = generateApiKey()
    expect(key).toMatch(/^mcp_[A-Za-z0-9]{43}$/)
  })

  it('has total length of 47', () => {
    expect(generateApiKey().length).toBe(47)
  })

  it('generates 100 unique keys', () => {
    const keys = new Set(Array.from({ length: 100 }, () => generateApiKey()))
    expect(keys.size).toBe(100)
  })

  it('has low modulo bias — each char within ±20% of expected frequency', () => {
    const SAMPLES = 10_000
    const CHARS = 62
    const expected = (SAMPLES * 43) / CHARS  // expected occurrences per char
    const counts = new Map<string, number>()

    for (let i = 0; i < SAMPLES; i++) {
      const key = generateApiKey().slice(4) // strip 'mcp_'
      for (const ch of key) {
        counts.set(ch, (counts.get(ch) ?? 0) + 1)
      }
    }

    // Every base62 char must appear with frequency within ±20% of expected
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
    for (const ch of alphabet) {
      const count = counts.get(ch) ?? 0
      expect(count).toBeGreaterThan(expected * 0.80)
      expect(count).toBeLessThan(expected * 1.20)
    }
  })
})

describe('isValidApiKey', () => {
  it('accepts a freshly generated key', () => {
    expect(isValidApiKey(generateApiKey())).toBe(true)
  })

  it('rejects wrong prefix', () => {
    expect(isValidApiKey('sk_' + 'A'.repeat(43))).toBe(false)
  })

  it('rejects key that is too short', () => {
    expect(isValidApiKey('mcp_' + 'A'.repeat(10))).toBe(false)
  })

  it('rejects key with special characters', () => {
    expect(isValidApiKey('mcp_' + 'A'.repeat(42) + '!')).toBe(false)
  })
})
