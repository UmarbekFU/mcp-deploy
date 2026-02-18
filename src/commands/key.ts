import chalk from 'chalk'
import ora from 'ora'
import { getDeployment, readProjectState, upsertDeployment } from '../utils/config.js'
import { resolveCredentials, setWorkerSecret } from '../providers/cloudflare/deployer.js'
import { generateApiKey } from '../auth/tokens.js'
import { loadDotEnv } from '../utils/env.js'
import { logger } from '../utils/logger.js'

// ── key show ──────────────────────────────────────────────────────────────────

export function runKeyShow(name?: string, opts: { json?: boolean } = {}): void {
  const d = resolveDeployment(name)

  if (opts.json) {
    logger.json({ name: d.name, apiKey: d.apiKey, url: d.url })
    return
  }

  logger.blank()
  logger.box([
    `${chalk.dim('Deployment:')} ${chalk.bold(d.name)}`,
    `${chalk.dim('URL:')}        ${chalk.cyan.underline(d.url)}`,
    `${chalk.dim('API Key:')}    ${chalk.yellow(d.apiKey)}`,
    '',
    chalk.dim('Usage:  Authorization: Bearer ' + d.apiKey),
  ])
}

// ── key rotate ────────────────────────────────────────────────────────────────

export async function runKeyRotate(name?: string, opts: { json?: boolean } = {}): Promise<void> {
  loadDotEnv()

  const d = resolveDeployment(name)
  const spinner = ora(`Rotating API key for ${chalk.bold(d.name)}…`).start()

  const newKey = generateApiKey()

  try {
    const credentials = resolveCredentials({ accountId: d.accountId })
    await setWorkerSecret(credentials, d.scriptName, 'API_KEY', newKey)
  } catch (err: unknown) {
    spinner.fail('Failed to update Cloudflare secret')
    throw err
  }

  upsertDeployment({ ...d, apiKey: newKey, lastUpdated: new Date().toISOString() })
  spinner.succeed(`API key rotated for ${chalk.bold(d.name)}`)

  if (opts.json) {
    logger.json({ success: true, name: d.name, apiKey: newKey })
    return
  }

  logger.blank()
  logger.box([
    chalk.green('Key rotated successfully'),
    '',
    `${chalk.dim('New API Key:')} ${chalk.yellow(newKey)}`,
    '',
    chalk.dim('Old key is now invalid. Update your MCP client config.'),
  ])
}

// ── Helper ────────────────────────────────────────────────────────────────────

function resolveDeployment(name?: string) {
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
  return d
}
