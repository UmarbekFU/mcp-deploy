import { describe, it, expect } from 'vitest'
import { formatBytes, WARN_SIZE, MAX_SIZE } from '../src/core/bundler.js'

describe('formatBytes', () => {
  it('formats 0 bytes', () => {
    expect(formatBytes(0)).toBe('0B')
  })

  it('formats 512 bytes', () => {
    expect(formatBytes(512)).toBe('512B')
  })

  it('formats 1023 bytes as bytes (below 1KB)', () => {
    expect(formatBytes(1023)).toBe('1023B')
  })

  it('formats 1024 bytes as 1.0KB', () => {
    expect(formatBytes(1024)).toBe('1.0KB')
  })

  it('formats 2048 bytes as 2.0KB', () => {
    expect(formatBytes(2048)).toBe('2.0KB')
  })

  it('formats 5MB correctly', () => {
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.00MB')
  })
})

describe('bundle size constants', () => {
  it('WARN_SIZE is 5MB', () => {
    expect(WARN_SIZE).toBe(5 * 1024 * 1024)
  })

  it('MAX_SIZE is less than 26MB (CF Worker limit)', () => {
    expect(MAX_SIZE).toBeLessThan(26 * 1024 * 1024)
  })
})
