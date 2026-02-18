import { describe, it, expect } from 'vitest'
import {
  generateWorkerCode,
  generateWranglerToml,
  type WorkerTemplateOptions,
} from '../src/providers/cloudflare/templates/worker.js'

const BASE_OPTS: WorkerTemplateOptions = {
  serverEntryPath: '/home/user/my-server/src/index.ts',
  exportConvention: 'default-server',
  scriptName: 'my-mcp-server',
  serverName: 'My MCP Server',
}

// ── generateWorkerCode — import conventions ───────────────────────────────────

describe('generateWorkerCode — import statements', () => {
  it('default-server: imports default export as _userServer', () => {
    const code = generateWorkerCode({ ...BASE_OPTS, exportConvention: 'default-server' })
    expect(code).toContain("import _userServer from '/home/user/my-server/src/index.ts'")
  })

  it('default-factory: imports default export as _userServer', () => {
    const code = generateWorkerCode({ ...BASE_OPTS, exportConvention: 'default-factory' })
    expect(code).toContain("import _userServer from '/home/user/my-server/src/index.ts'")
  })

  it('named-server: imports named server binding', () => {
    const code = generateWorkerCode({ ...BASE_OPTS, exportConvention: 'named-server' })
    expect(code).toContain("import { server as _userServer } from '/home/user/my-server/src/index.ts'")
  })

  it('named-factory: imports createServer factory', () => {
    const code = generateWorkerCode({ ...BASE_OPTS, exportConvention: 'named-factory' })
    expect(code).toContain("import { createServer as _userServerFactory } from '/home/user/my-server/src/index.ts'")
  })
})

// ── generateWorkerCode — template contents ────────────────────────────────────

describe('generateWorkerCode — required template sections', () => {
  const code = generateWorkerCode(BASE_OPTS)

  it('contains Env interface with MCP_SESSION and API_KEY', () => {
    expect(code).toContain('MCP_SESSION')
    expect(code).toContain('API_KEY')
  })

  it('checks Bearer token auth', () => {
    expect(code).toContain('Bearer')
  })

  it('has /health endpoint', () => {
    expect(code).toContain('/health')
  })

  it('has /info endpoint', () => {
    expect(code).toContain('/info')
  })

  it('exports McpSession Durable Object class', () => {
    expect(code).toContain('class McpSession')
  })

  it('uses alarm() for keep-alive / session timeout', () => {
    expect(code).toContain('alarm()')
  })

  it('has rate limiting logic', () => {
    expect(code).toContain('Rate limit')
  })

  it('sends SSE ping comment', () => {
    expect(code).toContain(': ping')
  })

  it('includes the script name in a comment header', () => {
    expect(code).toContain('my-mcp-server')
  })

  it('includes the server name in /info response', () => {
    expect(code).toContain('My MCP Server')
  })
})

// ── generateWranglerToml ──────────────────────────────────────────────────────

describe('generateWranglerToml', () => {
  const toml = generateWranglerToml({
    scriptName: 'test-worker',
    accountId: 'abc123',
  })

  it('sets the script name', () => {
    expect(toml).toContain('name = "test-worker"')
  })

  it('sets the account ID', () => {
    expect(toml).toContain('account_id = "abc123"')
  })

  it('declares MCP_SESSION DO binding', () => {
    expect(toml).toContain('name = "MCP_SESSION"')
    expect(toml).toContain('class_name = "McpSession"')
  })

  it('enables nodejs_compat flag', () => {
    expect(toml).toContain('nodejs_compat')
  })

  it('includes [[migrations]] block on first deploy (isUpdate: false)', () => {
    const firstToml = generateWranglerToml({
      scriptName: 'test-worker',
      accountId: 'abc123',
      isUpdate: false,
    })
    expect(firstToml).toContain('[[migrations]]')
    expect(firstToml).toContain('new_classes = ["McpSession"]')
  })

  it('omits [[migrations]] block on update (isUpdate: true)', () => {
    const updateToml = generateWranglerToml({
      scriptName: 'test-worker',
      accountId: 'abc123',
      isUpdate: true,
    })
    expect(updateToml).not.toContain('[[migrations]]')
  })
})
