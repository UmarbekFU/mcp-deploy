/**
 * Generates the Cloudflare Worker wrapper code for a given MCP server.
 *
 * Architecture:
 *   Main Worker  →  routes auth + SSE/POST  →  McpSessionDO (Durable Object)
 *   McpSessionDO →  owns one MCP Server instance per client connection
 *
 * Protocol (MCP over HTTP+SSE):
 *   GET  /sse                    — open SSE stream, get sessionId in first event
 *   POST /messages?sessionId=X  — send JSON-RPC messages to that session
 */

import type { ExportConvention } from '../../../core/analyzer.js'

export interface WorkerTemplateOptions {
  /** Relative import path to the user's server (from the wrapper file) */
  serverImportPath: string
  /** How the user exports their server */
  exportConvention: ExportConvention
  /** Name for the CF Worker script */
  scriptName: string
}

export function generateWorkerCode(opts: WorkerTemplateOptions): string {
  const serverImport = buildServerImport(opts.serverImportPath, opts.exportConvention)
  const serverFactory = buildServerFactory(opts.exportConvention)

  return `
// =============================================================================
// mcp-deploy — Generated Cloudflare Worker
// Script: ${opts.scriptName}
// DO NOT EDIT — regenerate with: mcp-deploy ./your-server --update
// =============================================================================

${serverImport}

// ── Types ────────────────────────────────────────────────────────────────────

interface Env {
  MCP_SESSION: DurableObjectNamespace
  API_KEY: string
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function unauthorized(reason = 'Unauthorized') {
  return new Response(JSON.stringify({ error: reason }), {
    status: 401,
    headers: {
      'Content-Type': 'application/json',
      'WWW-Authenticate': 'Bearer realm="mcp-deploy"',
    },
  })
}

function cors(res: Response): Response {
  const h = new Headers(res.headers)
  h.set('Access-Control-Allow-Origin', '*')
  h.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  h.set('Access-Control-Allow-Headers', 'Authorization, Content-Type')
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h })
}

// ── Main Worker ───────────────────────────────────────────────────────────────

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    // CORS preflight
    if (request.method === 'OPTIONS') {
      return cors(new Response(null, { status: 204 }))
    }

    // Auth: Bearer token
    const authHeader = request.headers.get('Authorization') ?? ''
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : ''
    if (token !== env.API_KEY) {
      return cors(unauthorized())
    }

    const url = new URL(request.url)

    // Health check
    if (url.pathname === '/health' && request.method === 'GET') {
      return cors(new Response(JSON.stringify({ status: 'ok', transport: 'sse' }), {
        headers: { 'Content-Type': 'application/json' },
      }))
    }

    // Route SSE + messages to Durable Objects
    if (url.pathname === '/sse' && request.method === 'GET') {
      const id = env.MCP_SESSION.newUniqueId()
      const stub = env.MCP_SESSION.get(id)
      // Attach the DO id as a header so the DO can embed it in the endpoint event
      const modifiedReq = new Request(request.url, {
        method: request.method,
        headers: { ...Object.fromEntries(request.headers), 'X-Session-Id': id.toString() },
      })
      return stub.fetch(modifiedReq)
    }

    if (url.pathname === '/messages' && request.method === 'POST') {
      const sessionId = url.searchParams.get('sessionId')
      if (!sessionId) {
        return cors(new Response('Missing sessionId', { status: 400 }))
      }
      try {
        const id = env.MCP_SESSION.idFromString(sessionId)
        const stub = env.MCP_SESSION.get(id)
        return stub.fetch(request)
      } catch {
        return cors(new Response('Invalid or expired sessionId', { status: 410 }))
      }
    }

    return cors(new Response(JSON.stringify({
      error: 'Not found',
      endpoints: { sse: 'GET /sse', messages: 'POST /messages?sessionId=<id>' },
    }), { status: 404, headers: { 'Content-Type': 'application/json' } }))
  },
}

// ── Durable Object: one per MCP session ─────────────────────────────────────

export class McpSession {
  private transport: CloudflareSSETransport | null = null
  private sessionId: string | null = null

  constructor(private state: DurableObjectState, private env: Env) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)

    // ── Open SSE connection ──────────────────────────────────────────────────
    if (url.pathname === '/sse' && request.method === 'GET') {
      this.sessionId = request.headers.get('X-Session-Id') ?? this.state.id.toString()

      const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
      const writer = writable.getWriter()
      const encoder = new TextEncoder()

      const writeSSE = async (event: string, data: string) => {
        const chunk = event ? \`event: \${event}\\ndata: \${data}\\n\\n\` : \`data: \${data}\\n\\n\`
        await writer.write(encoder.encode(chunk))
      }

      // Build the POST endpoint URL the client will use
      const postEndpoint = new URL(request.url)
      postEndpoint.pathname = '/messages'
      postEndpoint.search = \`?sessionId=\${this.sessionId}\`

      // MCP SSE transport implementation
      this.transport = new CloudflareSSETransport(postEndpoint.toString(), writeSSE, writer)

      // Instantiate + connect user's MCP server
      const server = ${serverFactory}
      if (!server || typeof server.connect !== 'function') {
        throw new Error(
          'Your MCP server entry must export a Server instance or a factory function.\\n' +
          'See: https://github.com/your-org/mcp-deploy#export-conventions'
        )
      }
      await server.connect(this.transport)

      const response = new Response(readable, {
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          'Connection': 'keep-alive',
          'X-Accel-Buffering': 'no',
          'Access-Control-Allow-Origin': '*',
        },
      })
      return response
    }

    // ── Receive client message ───────────────────────────────────────────────
    if (url.pathname === '/messages' && request.method === 'POST') {
      if (!this.transport) {
        return new Response('No active SSE session on this DO — reconnect via GET /sse', {
          status: 409,
        })
      }
      try {
        const body = await request.text()
        await this.transport.handleMessage(body)
        return new Response('Accepted', { status: 202 })
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        return new Response(\`Bad request: \${msg}\`, { status: 400 })
      }
    }

    return new Response('Not found', { status: 404 })
  }
}

// ── CloudflareSSETransport ───────────────────────────────────────────────────
// A minimal MCP Transport that bridges the CF Workers SSE stream to the MCP SDK.

type SSEWriter = (event: string, data: string) => Promise<void>

class CloudflareSSETransport {
  onclose?: () => void
  onerror?: (err: Error) => void
  onmessage?: (msg: unknown) => void

  private started = false

  constructor(
    private readonly postEndpoint: string,
    private readonly write: SSEWriter,
    private readonly writer: WritableStreamDefaultWriter<Uint8Array>
  ) {}

  async start(): Promise<void> {
    if (this.started) return
    this.started = true
    // Send the MCP-required endpoint event so the client knows where to POST
    await this.write('endpoint', this.postEndpoint)
  }

  async send(message: unknown): Promise<void> {
    await this.write('message', JSON.stringify(message))
  }

  async handleMessage(rawBody: string): Promise<void> {
    let parsed: unknown
    try {
      parsed = JSON.parse(rawBody)
    } catch {
      throw new Error('Invalid JSON')
    }
    this.onmessage?.(parsed)
  }

  async close(): Promise<void> {
    try { await this.writer.close() } catch { /* already closed */ }
    this.onclose?.()
  }
}
`.trimStart()
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function buildServerImport(importPath: string, convention: ExportConvention): string {
  // Normalise to relative import
  const p = importPath.startsWith('.') ? importPath : `./${importPath}`

  switch (convention) {
    case 'default-server':
    case 'default-factory':
      return `import _userServer from '${p}'`
    case 'named-server':
      return `import { server as _userServer } from '${p}'`
    case 'named-factory':
      return `import { createServer as _userServerFactory } from '${p}'`
    default:
      // Fallback: try default import, hope for the best
      return `import _userServer from '${p}'`
  }
}

function buildServerFactory(convention: ExportConvention): string {
  switch (convention) {
    case 'default-server':
    case 'named-server':
      return '_userServer'
    case 'default-factory':
      return '(typeof _userServer === "function" ? _userServer() : _userServer)'
    case 'named-factory':
      return '_userServerFactory()'
    default:
      return '(typeof _userServer === "function" ? _userServer() : _userServer)'
  }
}

// ── wrangler.toml generator ──────────────────────────────────────────────────

export interface WranglerOptions {
  scriptName: string
  accountId: string
  compatibilityDate?: string
}

export function generateWranglerToml(opts: WranglerOptions): string {
  const date = opts.compatibilityDate ?? new Date().toISOString().slice(0, 10)
  return `
name = "${opts.scriptName}"
main = "worker.js"
compatibility_date = "${date}"
compatibility_flags = ["nodejs_compat"]

account_id = "${opts.accountId}"

[[durable_objects.bindings]]
name = "MCP_SESSION"
class_name = "McpSession"

[[migrations]]
tag = "v1"
new_classes = ["McpSession"]
`.trimStart()
}
