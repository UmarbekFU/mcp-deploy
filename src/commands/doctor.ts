/**
 * `mcp-deploy doctor` — diagnose your environment
 *
 * Checks (in parallel):
 *   1. Node.js version ≥ 18
 *   2. wrangler installed and accessible
 *   3. Cloudflare credentials valid (if configured)
 *   4. Local state.json parseable
 */

import chalk from 'chalk'
import { execa } from 'execa'
import { loadDotEnv } from '../utils/env.js'
import { readProjectState, globalConfig } from '../utils/config.js'
import { resolveCredentials, cfFetch } from '../providers/cloudflare/deployer.js'
import { logger } from '../utils/logger.js'

interface CheckResult {
  label: string
  ok: boolean
  detail: string
}

export async function runDoctor(): Promise<void> {
  loadDotEnv()

  logger.blank()
  logger.info('Running diagnostics…')
  logger.blank()

  const checks = await Promise.allSettled([
    checkNode(),
    checkWrangler(),
    checkCloudflare(),
    checkState(),
  ])

  const results: CheckResult[] = checks.map((r, i) => {
    if (r.status === 'fulfilled') return r.value
    return {
      label: ['Node.js', 'wrangler', 'Cloudflare credentials', 'Local state'][i]!,
      ok: false,
      detail: r.reason instanceof Error ? r.reason.message : String(r.reason),
    }
  })

  let allOk = true
  for (const r of results) {
    const icon = r.ok ? chalk.green('✓') : chalk.red('✗')
    const label = r.ok ? chalk.white(r.label.padEnd(28)) : chalk.red(r.label.padEnd(28))
    console.log(`  ${icon}  ${label} ${chalk.dim(r.detail)}`)
    if (!r.ok) allOk = false
  }

  console.log()

  if (allOk) {
    logger.success('All checks passed — you\'re ready to deploy!')
  } else {
    logger.warn('Some checks failed. Fix the issues above and re-run mcp-deploy doctor.')
    process.exit(1)
  }
}

async function checkNode(): Promise<CheckResult> {
  const major = parseInt(process.version.slice(1), 10)
  return {
    label: 'Node.js',
    ok: major >= 18,
    detail: major >= 18
      ? `v${major} ✓  (required: ≥18)`
      : `${process.version}  ✗  (required: ≥18)`,
  }
}

async function checkWrangler(): Promise<CheckResult> {
  try {
    const result = await execa('npx', ['wrangler', '--version'], { reject: false, all: true })
    const version = (result.all ?? '').match(/\d+\.\d+\.\d+/)?.[0] ?? 'unknown'
    return {
      label: 'wrangler',
      ok: result.exitCode === 0,
      detail: result.exitCode === 0 ? `v${version}` : 'not found — run: npm install -g wrangler',
    }
  } catch {
    return { label: 'wrangler', ok: false, detail: 'not accessible via npx' }
  }
}

async function checkCloudflare(): Promise<CheckResult> {
  try {
    const cfConfig = globalConfig.get('cloudflare')
    const creds = resolveCredentials({
      accountId: cfConfig?.accountId,
      apiToken:  cfConfig?.apiToken,
    })
    await cfFetch(creds, 'GET', `/accounts/${creds.accountId}`)
    return {
      label: 'Cloudflare credentials',
      ok: true,
      detail: `account ${creds.accountId.slice(0, 8)}… verified`,
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message.split('\n')[0]! : String(err)
    return { label: 'Cloudflare credentials', ok: false, detail: msg }
  }
}

async function checkState(): Promise<CheckResult> {
  try {
    const state = readProjectState()
    const count = state.deployments.length
    return {
      label: 'Local state',
      ok: true,
      detail: count === 0 ? 'no deployments yet' : `${count} deployment(s) found`,
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message.split('\n')[0]! : String(err)
    return { label: 'Local state', ok: false, detail: msg }
  }
}
