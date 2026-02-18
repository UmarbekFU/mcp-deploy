/**
 * Cloudflare Workers deployer.
 * Uses the Cloudflare REST API directly for full programmatic control.
 * Falls back to wrangler CLI for the initial script upload (handles DO migrations).
 */

import { execa } from 'execa'
import fs from 'fs'
import path from 'path'
import type { BundleResult } from '../../core/bundler.js'

export interface CloudflareCredentials {
  accountId: string
  apiToken: string
}

export interface DeployOptions {
  scriptName: string
  bundle: BundleResult
  apiKey: string         // MCP bearer token to set as CF secret
  credentials: CloudflareCredentials
  wranglerTomlPath: string
  verbose?: boolean
}

export interface DeployResult {
  url: string
  scriptName: string
}

const CF_API = 'https://api.cloudflare.com/client/v4'

// ── Main deploy entry ────────────────────────────────────────────────────────

export async function deployCloudflareworker(opts: DeployOptions): Promise<DeployResult> {
  const { scriptName, bundle, credentials, verbose } = opts

  // 1. Deploy via wrangler (handles DO migrations, bindings, etc.)
  await runWranglerDeploy(bundle.outDir, credentials, verbose)

  // 2. Set the API_KEY secret via CF API
  await setSecret(credentials, scriptName, 'API_KEY', opts.apiKey)

  // 3. Resolve the deployed URL
  const url = await resolveWorkerUrl(credentials, scriptName)

  return { url, scriptName }
}

// ── Wrangler deploy ──────────────────────────────────────────────────────────

async function runWranglerDeploy(
  outDir: string,
  creds: CloudflareCredentials,
  verbose = false
): Promise<void> {
  const env: Record<string, string> = {
    ...process.env as Record<string, string>,
    CLOUDFLARE_API_TOKEN: creds.apiToken,
    CLOUDFLARE_ACCOUNT_ID: creds.accountId,
  }

  const result = await execa(
    'npx', ['wrangler', 'deploy', '--config', path.join(outDir, 'wrangler.toml')],
    { cwd: outDir, env, reject: false, all: true }
  )

  if (verbose) {
    console.log(result.all ?? '')
  }

  if (result.exitCode !== 0) {
    // Parse common wrangler errors into helpful messages
    const output = result.all ?? ''
    if (output.includes('Authentication error')) {
      throw new Error(
        'Cloudflare authentication failed.\n' +
        'Check your CLOUDFLARE_API_TOKEN has "Workers Scripts:Edit" permission.'
      )
    }
    if (output.includes('workers.dev subdomain')) {
      throw new Error(
        'Your account does not have a workers.dev subdomain configured.\n' +
        'Visit https://dash.cloudflare.com/?to=/:account/workers and enable it.'
      )
    }
    throw new Error(`wrangler deploy failed:\n${output}`)
  }
}

// ── CF API helpers ───────────────────────────────────────────────────────────

async function cfFetch<T = unknown>(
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
  })

  const data = (await res.json()) as { success: boolean; errors: Array<{ message: string }>; result: T }

  if (!data.success) {
    const msgs = data.errors.map(e => e.message).join(', ')
    throw new Error(`Cloudflare API error: ${msgs}`)
  }

  return data.result
}

async function setSecret(
  creds: CloudflareCredentials,
  scriptName: string,
  secretName: string,
  secretValue: string
): Promise<void> {
  await cfFetch(
    creds,
    'PUT',
    `/accounts/${creds.accountId}/workers/scripts/${scriptName}/secrets`,
    { name: secretName, text: secretValue, type: 'secret_text' }
  )
}

async function resolveWorkerUrl(
  creds: CloudflareCredentials,
  scriptName: string
): Promise<string> {
  // Get the account's workers.dev subdomain
  const subdomain = await cfFetch<{ subdomain: string }>(
    creds,
    'GET',
    `/accounts/${creds.accountId}/workers/subdomain`
  )
  return `https://${scriptName}.${subdomain.subdomain}.workers.dev`
}

// ── Credential resolution ────────────────────────────────────────────────────

export function resolveCredentials(): CloudflareCredentials {
  const accountId = process.env['CLOUDFLARE_ACCOUNT_ID']
  const apiToken = process.env['CLOUDFLARE_API_TOKEN']

  const missing: string[] = []
  if (!accountId) missing.push('CLOUDFLARE_ACCOUNT_ID')
  if (!apiToken) missing.push('CLOUDFLARE_API_TOKEN')

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(', ')}\n\n` +
      `Set them before deploying:\n` +
      `  export CLOUDFLARE_ACCOUNT_ID=your_account_id\n` +
      `  export CLOUDFLARE_API_TOKEN=your_api_token\n\n` +
      `Get your account ID: https://dash.cloudflare.com\n` +
      `Create an API token: https://dash.cloudflare.com/profile/api-tokens\n` +
      `  (use "Edit Cloudflare Workers" template)`
    )
  }

  return { accountId: accountId!, apiToken: apiToken! }
}
