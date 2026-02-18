/**
 * Cloudflare Workers deployer — production-grade with retries and clean error messages.
 */

import { execa } from 'execa'
import path from 'path'
import type { BundleResult } from '../../core/bundler.js'

export interface CloudflareCredentials {
  accountId: string
  apiToken: string
}

export interface DeployOptions {
  scriptName: string
  bundle: BundleResult
  apiKey: string
  credentials: CloudflareCredentials
  wranglerTomlPath: string
  verbose?: boolean
}

export interface DeployResult {
  url: string
  scriptName: string
}

const CF_API = 'https://api.cloudflare.com/client/v4'
const TIMEOUT_MS = 15_000

// ── Main deploy entry ─────────────────────────────────────────────────────────

export async function deployCloudflareworker(opts: DeployOptions): Promise<DeployResult> {
  const { scriptName, bundle, credentials, verbose } = opts

  // 1. Validate credentials against CF API before running wrangler
  await validateCredentials(credentials)

  // 2. Deploy via wrangler (handles DO migrations, bindings, script upload)
  const wranglerUrl = await runWranglerDeploy(bundle.outDir, credentials, verbose)

  // 3. Set the API_KEY secret
  await withRetry(() => setSecret(credentials, scriptName, 'API_KEY', opts.apiKey))

  // 4. Resolve final URL (prefer wrangler output, fallback to subdomain API)
  const url = wranglerUrl ?? await withRetry(() => resolveWorkerUrl(credentials, scriptName))

  return { url, scriptName }
}

// ── Credential pre-flight ─────────────────────────────────────────────────────

async function validateCredentials(creds: CloudflareCredentials): Promise<void> {
  try {
    await cfFetch(creds, 'GET', `/accounts/${creds.accountId}`)
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    if (msg.includes('10000') || msg.includes('Unknown account')) {
      throw new Error(
        `CLOUDFLARE_ACCOUNT_ID "${creds.accountId}" not found.\n` +
        `Find your account ID at https://dash.cloudflare.com (right sidebar).`
      )
    }
    if (msg.includes('9109') || msg.includes('Invalid API Token') || msg.includes('Authentication')) {
      throw new Error(
        `CLOUDFLARE_API_TOKEN is invalid or missing required permissions.\n` +
        `Create a token with "Edit Cloudflare Workers" at:\n` +
        `https://dash.cloudflare.com/profile/api-tokens`
      )
    }
    throw new Error(`Cloudflare credential check failed: ${msg}`)
  }
}

// ── Wrangler deploy ───────────────────────────────────────────────────────────

async function runWranglerDeploy(
  outDir: string,
  creds: CloudflareCredentials,
  verbose = false
): Promise<string | null> {
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    CLOUDFLARE_API_TOKEN: creds.apiToken,
    CLOUDFLARE_ACCOUNT_ID: creds.accountId,
    FORCE_COLOR: '0',
  }

  const result = await execa(
    'npx', ['wrangler', 'deploy', '--config', path.join(outDir, 'wrangler.toml')],
    { cwd: outDir, env, reject: false, all: true }
  )

  if (verbose) process.stdout.write((result.all ?? '') + '\n')

  if (result.exitCode !== 0) {
    const out = result.all ?? ''
    if (/authentication|invalid.*token/i.test(out)) {
      throw new Error(
        'Cloudflare authentication failed.\n' +
        'Verify CLOUDFLARE_API_TOKEN has "Workers Scripts:Edit" permission.'
      )
    }
    if (/workers\.dev subdomain|no.*subdomain/i.test(out)) {
      throw new Error(
        'Your account has no workers.dev subdomain enabled.\n' +
        'Visit https://dash.cloudflare.com/?to=/:account/workers to enable it.'
      )
    }
    if (/wrangler.*not found|command not found/i.test(out)) {
      throw new Error(
        'wrangler not found. Install it:\n' +
        '  npm install -g wrangler\n' +
        '  — or — npx wrangler is not available in your PATH.'
      )
    }
    throw new Error(`wrangler deploy failed (exit ${result.exitCode}):\n\n${out}`)
  }

  // Extract URL from wrangler output: "Published my-worker (url: https://...)"
  const urlMatch = (result.all ?? '').match(/https:\/\/\S+\.workers\.dev/)
  return urlMatch?.[0] ?? null
}

// ── CF API helpers ────────────────────────────────────────────────────────────

export async function cfFetch<T = unknown>(
  creds: CloudflareCredentials,
  method: string,
  endpoint: string,
  body?: unknown
): Promise<T> {
  const res = await fetch(`${CF_API}${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${creds.apiToken}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })

  const data = (await res.json()) as {
    success: boolean
    errors: Array<{ code: number; message: string }>
    result: T
  }

  if (!data.success) {
    const msgs = data.errors.map(e => `[${e.code}] ${e.message}`).join('; ')
    throw new Error(msgs)
  }

  return data.result
}

async function setSecret(
  creds: CloudflareCredentials,
  scriptName: string,
  secretName: string,
  secretValue: string
): Promise<void> {
  // CF API: PUT /accounts/{id}/workers/scripts/{name}/secrets  (bulk upsert)
  await cfFetch(
    creds, 'PUT',
    `/accounts/${creds.accountId}/workers/scripts/${scriptName}/secrets`,
    { name: secretName, text: secretValue, type: 'secret_text' }
  )
}

async function resolveWorkerUrl(
  creds: CloudflareCredentials,
  scriptName: string
): Promise<string> {
  const sub = await cfFetch<{ subdomain: string }>(
    creds, 'GET', `/accounts/${creds.accountId}/workers/subdomain`
  )
  return `https://${scriptName}.${sub.subdomain}.workers.dev`
}

export async function setWorkerSecret(
  creds: CloudflareCredentials,
  scriptName: string,
  secretName: string,
  secretValue: string
): Promise<void> {
  await setSecret(creds, scriptName, secretName, secretValue)
}

export async function deleteWorker(
  creds: CloudflareCredentials,
  scriptName: string
): Promise<void> {
  await cfFetch(
    creds, 'DELETE',
    `/accounts/${creds.accountId}/workers/scripts/${scriptName}`
  )
}

export async function setWorkerEnvVar(
  creds: CloudflareCredentials,
  scriptName: string,
  key: string,
  value: string
): Promise<void> {
  await cfFetch(
    creds, 'PUT',
    `/accounts/${creds.accountId}/workers/scripts/${scriptName}/secrets`,
    { name: key, text: value, type: 'secret_text' }
  )
}

export async function deleteWorkerEnvVar(
  creds: CloudflareCredentials,
  scriptName: string,
  key: string
): Promise<void> {
  await cfFetch(
    creds, 'DELETE',
    `/accounts/${creds.accountId}/workers/scripts/${scriptName}/secrets/${key}`
  )
}

export async function listWorkerEnvVars(
  creds: CloudflareCredentials,
  scriptName: string
): Promise<Array<{ name: string; type: string }>> {
  return cfFetch<Array<{ name: string; type: string }>>(
    creds, 'GET',
    `/accounts/${creds.accountId}/workers/scripts/${scriptName}/secrets`
  )
}

// ── Retry with exponential backoff ────────────────────────────────────────────

async function withRetry<T>(
  fn: () => Promise<T>,
  attempts = 3,
  baseDelayMs = 1000
): Promise<T> {
  let lastErr: unknown
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn()
    } catch (err) {
      lastErr = err
      if (i < attempts - 1) {
        await new Promise(r => setTimeout(r, baseDelayMs * 2 ** i))
      }
    }
  }
  throw lastErr
}

// ── Credential resolution ─────────────────────────────────────────────────────

export function resolveCredentials(fallback?: { accountId?: string; apiToken?: string }): CloudflareCredentials {
  const accountId = process.env['CLOUDFLARE_ACCOUNT_ID'] ?? fallback?.accountId
  const apiToken  = process.env['CLOUDFLARE_API_TOKEN']  ?? fallback?.apiToken

  const missing: string[] = []
  if (!accountId) missing.push('CLOUDFLARE_ACCOUNT_ID')
  if (!apiToken)  missing.push('CLOUDFLARE_API_TOKEN')

  if (missing.length > 0) {
    throw new Error(
      `Missing Cloudflare credentials: ${missing.join(', ')}\n\n` +
      `Option 1 — Environment variables:\n` +
      `  export CLOUDFLARE_ACCOUNT_ID=<your-account-id>\n` +
      `  export CLOUDFLARE_API_TOKEN=<your-api-token>\n\n` +
      `Option 2 — .env file in your project:\n` +
      `  CLOUDFLARE_ACCOUNT_ID=<your-account-id>\n` +
      `  CLOUDFLARE_API_TOKEN=<your-api-token>\n\n` +
      `Option 3 — Global config:\n` +
      `  mcp-deploy config set cloudflare.accountId <id>\n` +
      `  mcp-deploy config set cloudflare.apiToken <token>\n\n` +
      `Get your account ID:  https://dash.cloudflare.com (right sidebar)\n` +
      `Create an API token:  https://dash.cloudflare.com/profile/api-tokens\n` +
      `                      (use "Edit Cloudflare Workers" template)`
    )
  }

  return { accountId: accountId!, apiToken: apiToken! }
}
