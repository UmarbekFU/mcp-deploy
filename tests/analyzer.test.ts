import { describe, it, expect } from 'vitest'
import { detectExportConvention, detectServerName } from '../src/core/analyzer.js'

// ── detectExportConvention ────────────────────────────────────────────────────

describe('detectExportConvention', () => {
  it('detects default-server: export default server', () => {
    expect(detectExportConvention('export default server')).toBe('default-server')
  })

  it('detects default-server: export default new McpServer(...)', () => {
    expect(detectExportConvention('export default new McpServer({ name: "x" })')).toBe('default-server')
  })

  it('detects default-factory: export default function', () => {
    expect(detectExportConvention('export default function createServer() {}')).toBe('default-factory')
  })

  it('detects default-factory: export default async function', () => {
    expect(detectExportConvention('export default async function() {}')).toBe('default-factory')
  })

  it('detects default-factory: export default () =>', () => {
    expect(detectExportConvention('export default () => server')).toBe('default-factory')
  })

  it('detects named-server: export const server =', () => {
    expect(detectExportConvention('export const server = new McpServer()')).toBe('named-server')
  })

  it('detects named-server: export { server }', () => {
    expect(detectExportConvention('const server = new McpServer()\nexport { server }')).toBe('named-server')
  })

  it('detects named-factory: export function createServer', () => {
    expect(detectExportConvention('export function createServer() { return new McpServer() }')).toBe('named-factory')
  })

  it('detects named-factory: export const createServer =', () => {
    expect(detectExportConvention('export const createServer = () => new McpServer()')).toBe('named-factory')
  })

  it('returns unknown when no known export found', () => {
    expect(detectExportConvention('const s = new McpServer()')).toBe('unknown')
  })

  it('does not match commented-out export (// stripped before call)', () => {
    // Caller strips // comments; simulate already-stripped source
    const stripped = 'const server = new McpServer()'
    expect(detectExportConvention(stripped)).toBe('unknown')
  })

  it('does not match partial word (serverConfig is not server)', () => {
    expect(detectExportConvention('export const serverConfig = {}')).toBe('unknown')
  })

  it('prefers default-server over default-factory when both could match', () => {
    // export default server — should match default-server (checked first)
    expect(detectExportConvention('export default server')).toBe('default-server')
  })

  it('detects named-factory: export async function createServer', () => {
    expect(detectExportConvention('export async function createServer() {}')).toBe('named-factory')
  })
})

// ── detectServerName ──────────────────────────────────────────────────────────

describe('detectServerName', () => {
  it('extracts name with double quotes', () => {
    expect(detectServerName('new McpServer({ name: "my-server" })')).toBe('my-server')
  })

  it('extracts name with single quotes', () => {
    expect(detectServerName("new McpServer({ name: 'my-server' })")).toBe('my-server')
  })

  it('extracts name with backticks', () => {
    expect(detectServerName('new McpServer({ name: `my-server` })')).toBe('my-server')
  })

  it('returns mcp-server when name is missing', () => {
    expect(detectServerName('new McpServer({ version: "1.0.0" })')).toBe('mcp-server')
  })
})
