/**
 * Generates Cloudflare Worker v2 wrapper code for any MCP server.
 *
 * Architecture:
 *   Main Worker  ──auth──►  McpSessionDO  (one Durable Object per client)
 *   McpSessionDO ──────────►  user's MCP Server  (via CloudflareSSETransport)
 *
 * Protocol (MCP over HTTP+SSE):
 *   GET  /sse                    — open SSE stream; first event = POST endpoint URL
 *   POST /messages?sessionId=X  — send JSON-RPC message to active session
 *   GET  /health                 — liveness check
 *   GET  /info                   — server metadata + endpoint list
 */

import type { ExportConvention } from '../../../core/analyzer.js'

export interface WorkerTemplateOptions {
  /** Absolute path to the user's entry file (esbuild resolves it) */
  serverEntryPath: string
  /** How the user exports their server */
  exportConvention: ExportConvention
  /** CF Worker script name */
  scriptName: string
  /** Displayed server name */
  serverName: string
}

export function generateWorkerCode(opts: WorkerTemplateOptions): string {
  const serverImport = buildServerImport(opts.serverEntryPath, opts.exportConvention)
  const serverFactory = buildServerFactory(opts.exportConvention)

  return `
// mcp-deploy v2.0.0 — Generated Cloudflare Worker
// Script: ${opts.scriptName}  |  Server: ${opts.serverName}
// Regenerate: mcp-deploy update ./your-server

${serverImport}

interface AnalyticsDataset {
  writeDataPoint(event: { blobs?: string[]; indexes?: string[] }): void
}

interface Env {
  MCP_SESSION: DurableObjectNamespace
  API_KEY: string
  ANALYTICS?: AnalyticsDataset
  RATE_LIMIT_PER_MIN?: string
  SESSION_TIMEOUT_MIN?: string
  [key: string]: unknown
}

function reqId(): string {
  return crypto.randomUUID().slice(0, 8)
}

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function withCors(res: Response, id: string): Response {
  const h = new Headers(res.headers)
  h.set('Access-Control-Allow-Origin', '*')
  h.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  h.set('Access-Control-Allow-Headers', 'Authorization, Content-Type')
  h.set('X-Request-Id', id)
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h })
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const id = reqId()

    if (request.method === 'OPTIONS') {
      return withCors(new Response(null, { status: 204 }), id)
    }

    const authHeader = request.headers.get('Authorization') ?? ''
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : ''
    if (!env.API_KEY || token !== env.API_KEY) {
      return withCors(
        jsonRes({ error: 'Unauthorized', hint: 'Authorization: Bearer <api-key>' }, 401), id
      )
    }

    const url = new URL(request.url)

    // Analytics Engine — log every authenticated request
    env.ANALYTICS?.writeDataPoint({ blobs: [url.pathname, request.method], indexes: [url.pathname] })

    if (url.pathname === '/health' && request.method === 'GET') {
      return withCors(jsonRes({ status: 'ok', version: '2.0.0', ts: Date.now() }), id)
    }

    if (url.pathname === '/info' && request.method === 'GET') {
      return withCors(jsonRes({
        name: '${opts.serverName}',
        script: '${opts.scriptName}',
        transport: 'sse',
        endpoints: {
          sse:      'GET  /sse',
          messages: 'POST /messages?sessionId=<id>',
          health:   'GET  /health',
          info:     'GET  /info',
        },
      }), id)
    }

    if (url.pathname === '/sse' && request.method === 'GET') {
      const doId = env.MCP_SESSION.newUniqueId()
      const stub = env.MCP_SESSION.get(doId)
      const fwd = new Headers(request.headers)
      fwd.set('X-Session-Id', doId.toString())
      return stub.fetch(new Request(request.url, { method: 'GET', headers: fwd }))
    }

    if (url.pathname === '/messages' && request.method === 'POST') {
      const sessionId = url.searchParams.get('sessionId')
      if (!sessionId) {
        return withCors(jsonRes({ error: 'Missing ?sessionId= query param' }, 400), id)
      }
      try {
        const doId = env.MCP_SESSION.idFromString(sessionId)
        const stub = env.MCP_SESSION.get(doId)
        return withCors(await stub.fetch(request), id)
      } catch {
        return withCors(
          jsonRes({ error: 'Session not found or expired — reconnect via GET /sse' }, 410), id
        )
      }
    }

    return withCors(jsonRes({ error: 'Not found', docs: 'GET /info' }, 404), id)
  },
}

export class McpSession {
  private transport: CloudflareSSETransport | null = null
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null
  private reqCount = 0
  private windowStart = Date.now()
  private lastActivity = Date.now()
  private readonly RATE_LIMIT: number
  private readonly SESSION_TIMEOUT_MS: number

  constructor(private state: DurableObjectState, private env: Env) {
    this.RATE_LIMIT = parseInt(env.RATE_LIMIT_PER_MIN ?? '100') || 100
    this.SESSION_TIMEOUT_MS = (parseInt(env.SESSION_TIMEOUT_MIN ?? '30') || 30) * 60_000
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === '/sse' && request.method === 'GET') {
      const sessionId = request.headers.get('X-Session-Id') ?? this.state.id.toString()
      const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
      this.writer = writable.getWriter()
      const encoder = new TextEncoder()

      const writeSSE = async (event: string, data: string): Promise<void> => {
        const chunk = event
          ? \`event: \${event}\\ndata: \${data}\\n\\n\`
          : \`data: \${data}\\n\\n\`
        await this.writer!.write(encoder.encode(chunk))
      }

      const postUrl = new URL(request.url)
      postUrl.pathname = '/messages'
      postUrl.search = \`?sessionId=\${sessionId}\`
      this.transport = new CloudflareSSETransport(postUrl.toString(), writeSSE, this.writer)

      // Extract USER_* env vars for factory-style servers
      const userEnv = Object.fromEntries(
        Object.entries(this.env).filter(([k, v]) => k.startsWith('USER_') && typeof v === 'string')
      ) as Record<string, string>

      let server: { connect: (t: CloudflareSSETransport) => Promise<void> }
      try {
        server = await Promise.resolve(${serverFactory})
        if (!server || typeof server.connect !== 'function') {
          throw new Error('Not a valid MCP server instance (missing .connect method).')
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        await this.writer.close().catch(() => undefined)
        return new Response(
          \`Server init failed: \${msg}\\n\\nExport conventions:\\n\` +
          \`  export default server\\n  export const server = ...\\n\` +
          \`  export default function() { return new McpServer(...) }\\n\` +
          \`  export function createServer() { return new McpServer(...) }\`,
          { status: 500 }
        )
      }

      await server.connect(this.transport)
      await this.state.storage.setAlarm(Date.now() + 20_000)
      this.lastActivity = Date.now()

      return new Response(readable, {
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          'Connection': 'keep-alive',
          'X-Accel-Buffering': 'no',
          'Access-Control-Allow-Origin': '*',
        },
      })
    }

    if (url.pathname === '/messages' && request.method === 'POST') {
      if (this.isRateLimited()) {
        return new Response(
          JSON.stringify({ error: 'Rate limit exceeded — max 100 req/min' }),
          { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '60' } }
        )
      }
      if (!this.transport) {
        return new Response(
          JSON.stringify({ error: 'No active session — reconnect via GET /sse' }),
          { status: 409, headers: { 'Content-Type': 'application/json' } }
        )
      }
      const body = await request.text()
      try { JSON.parse(body) } catch {
        return new Response(
          JSON.stringify({ error: 'Invalid JSON in request body' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        )
      }
      try {
        await this.transport.handleMessage(body)
        this.lastActivity = Date.now()
        return new Response('Accepted', { status: 202 })
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        return new Response(
          JSON.stringify({ error: \`Handler error: \${msg}\` }),
          { status: 500, headers: { 'Content-Type': 'application/json' } }
        )
      }
    }

    return new Response('Not found', { status: 404 })
  }

  async alarm(): Promise<void> {
    if (!this.writer) return
    if (Date.now() - this.lastActivity > this.SESSION_TIMEOUT_MS) {
      try { await this.writer.close() } catch { /* closed */ }
      this.writer = null
      this.transport = null
      return
    }
    try {
      const enc = new TextEncoder()
      await this.writer.write(enc.encode(': ping\\n\\n'))
      await this.state.storage.setAlarm(Date.now() + 20_000)
    } catch {
      this.writer = null
      this.transport = null
    }
  }

  private isRateLimited(): boolean {
    const now = Date.now()
    if (now - this.windowStart > 60_000) { this.reqCount = 0; this.windowStart = now }
    return ++this.reqCount > this.RATE_LIMIT
  }
}

type SSEWriter = (event: string, data: string) => Promise<void>

class CloudflareSSETransport {
  onclose?: () => void
  onerror?: (err: Error) => void
  onmessage?: (msg: unknown) => void
  private started = false

  constructor(
    private readonly postEndpoint: string,
    private readonly write: SSEWriter,
    private readonly writerRef: WritableStreamDefaultWriter<Uint8Array>
  ) {}

  async start(): Promise<void> {
    if (this.started) return
    this.started = true
    await this.write('endpoint', this.postEndpoint)
  }

  async send(message: unknown): Promise<void> {
    await this.write('message', JSON.stringify(message))
  }

  async handleMessage(rawBody: string): Promise<void> {
    let parsed: unknown
    try { parsed = JSON.parse(rawBody) } catch {
      throw new Error('Malformed JSON-RPC payload')
    }
    this.onmessage?.(parsed)
  }

  async close(): Promise<void> {
    try { await this.writerRef.close() } catch { /* closed */ }
    this.onclose?.()
  }
}
`.trimStart()
}

function buildServerImport(entryPath: string, convention: ExportConvention): string {
  switch (convention) {
    case 'default-server':
    case 'default-factory':
      return `import _userServer from '${entryPath}'`
    case 'named-server':
      return `import { server as _userServer } from '${entryPath}'`
    case 'named-factory':
      return `import { createServer as _userServerFactory } from '${entryPath}'`
    default:
      return `import _userServer from '${entryPath}'`
  }
}

function buildServerFactory(convention: ExportConvention): string {
  switch (convention) {
    case 'default-server':
    case 'named-server':
      return '_userServer'
    case 'default-factory':
      return '(typeof _userServer === "function" ? _userServer(userEnv) : _userServer)'
    case 'named-factory':
      return '_userServerFactory(userEnv)'
    default:
      return '(typeof _userServer === "function" ? _userServer(userEnv) : _userServer)'
  }
}

export interface WranglerOptions {
  scriptName: string
  accountId: string
  compatibilityDate?: string
  isUpdate?: boolean
}

export function generateWranglerToml(opts: WranglerOptions): string {
  const date = opts.compatibilityDate ?? new Date().toISOString().slice(0, 10)
  const migrationTag = `v${Date.now()}`

  const migration = opts.isUpdate ? '' : `
[[migrations]]
tag = "${migrationTag}"
new_classes = ["McpSession"]
`

  return `name = "${opts.scriptName}"
main = "worker.js"
compatibility_date = "${date}"
compatibility_flags = ["nodejs_compat"]

account_id = "${opts.accountId}"

[[durable_objects.bindings]]
name = "MCP_SESSION"
class_name = "McpSession"
${migration}`.trimEnd() + '\n'
}
