/**
 * `mcp-deploy rollback [name] [--index N]`
 *
 * Re-deploys a previously bundled version stored in .mcp-deploy/history/.
 * Does NOT re-bundle — uses the exact stored bundle (deterministic).
 */

import chalk from 'chalk'
import fs from 'fs'
import path from 'path'
import os from 'os'
import ora from 'ora'
import { execa } from 'execa'
import { getDeployment, readProjectState, upsertDeployment } from '../utils/config.js'
import { resolveCredentials } from '../providers/cloudflare/deployer.js'
import { generateWranglerToml } from '../providers/cloudflare/templates/worker.js'
import { loadDotEnv } from '../utils/env.js'
import { logger } from '../utils/logger.js'

export interface RollbackCommandOptions {
  index?: number    // history index (0 = most recent, 1 = one before, etc.)
  json?: boolean
}

export async function runRollback(name?: string, opts: RollbackCommandOptions = {}): Promise<void> {
  loadDotEnv()

  // Resolve deployment
  let deploymentName = name
  if (!deploymentName) {
    const state = readProjectState()
    if (state.deployments.length === 0) {
      logger.error('No deployments found. Run: mcp-deploy ./your-server')
      process.exit(1)
    }
    deploymentName = state.deployments[0]!.name
  }

  const d = getDeployment(deploymentName)
  if (!d) {
    logger.error(`No deployment named "${deploymentName}" found.`)
    process.exit(1)
  }

  const historyIndex = opts.index ?? 0
  const history = d.history ?? []

  if (history.length === 0) {
    logger.error(`No rollback history for "${deploymentName}".`)
    logger.dim('History is recorded from the next deploy onwards.')
    process.exit(1)
  }

  const entry = history[historyIndex]
  if (!entry) {
    logger.error(`History index ${historyIndex} out of range (0–${history.length - 1}).`)
    process.exit(1)
  }

  if (!fs.existsSync(entry.bundleFile)) {
    logger.error(`Stored bundle not found: ${entry.bundleFile}`)
    logger.dim('The history file may have been deleted. Re-deploy to reset history.')
    process.exit(1)
  }

  logger.blank()
  logger.info(
    `Rolling back ${chalk.bold(deploymentName)} to ` +
    chalk.dim(`${entry.deployedAt.slice(0, 10)} — ${entry.bundleHash.slice(0, 12)}`)
  )
  logger.blank()

  // Copy bundle to fresh temp dir
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-rollback-'))
  const workerFile = path.join(outDir, 'worker.js')
  fs.copyFileSync(entry.bundleFile, workerFile)

  // Generate wrangler.toml (isUpdate=true to skip DO migrations)
  const credentials = resolveCredentials({ accountId: d.accountId })
  const wranglerToml = generateWranglerToml({
    scriptName: d.scriptName,
    accountId: credentials.accountId,
    isUpdate: true,
  })
  fs.writeFileSync(path.join(outDir, 'wrangler.toml'), wranglerToml, 'utf-8')

  const spinner = ora('Re-deploying via wrangler…').start()

  try {
    const env: Record<string, string> = {
      ...(process.env as Record<string, string>),
      CLOUDFLARE_API_TOKEN: credentials.apiToken,
      CLOUDFLARE_ACCOUNT_ID: credentials.accountId,
      FORCE_COLOR: '0',
    }
    const result = await execa(
      'npx', ['wrangler', 'deploy', '--config', path.join(outDir, 'wrangler.toml')],
      { cwd: outDir, env, reject: false, all: true }
    )

    if (result.exitCode !== 0) {
      spinner.fail('Rollback failed')
      throw new Error(`wrangler deploy failed (exit ${result.exitCode}):\n${result.all}`)
    }

    spinner.succeed(`Rolled back to ${chalk.dim(entry.deployedAt.slice(0, 10))}`)
  } finally {
    try { fs.rmSync(outDir, { recursive: true, force: true }) } catch { /* ignore */ }
  }

  const now = new Date().toISOString()
  upsertDeployment({ ...d, lastUpdated: now, bundleHash: entry.bundleHash })

  if (opts.json) {
    logger.json({ success: true, name: deploymentName, rolledBackTo: entry.deployedAt })
    return
  }

  logger.blank()
  logger.box([
    chalk.bold.green('Rollback complete'),
    '',
    `${chalk.dim('Deployment:')}  ${chalk.bold(deploymentName)}`,
    `${chalk.dim('Rolled to:')}   ${entry.deployedAt.slice(0, 10)}`,
    `${chalk.dim('Bundle hash:')} ${entry.bundleHash.slice(0, 12)}…`,
    '',
    chalk.dim('API key was NOT changed. Clients can reconnect immediately.'),
  ])
}
