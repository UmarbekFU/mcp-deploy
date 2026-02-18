/**
 * `mcp-deploy logs [name]` — tail Cloudflare Workers logs via CF Tail API.
 * Opens a WebSocket to the CF Tail endpoint and streams logs to stdout.
 */

import chalk from 'chalk'
import { execa } from 'execa'
import { getDeployment, readProjectState } from '../utils/config.js'
import { logger } from '../utils/logger.js'

export async function runLogs(name?: string): Promise<void> {
  let deploymentName = name
  if (!deploymentName) {
    const state = readProjectState()
    if (state.deployments.length === 0) {
      logger.warn('No deployments found. Run: mcp-deploy ./your-server')
      return
    }
    deploymentName = state.deployments[0]!.name
  }

  const d = getDeployment(deploymentName)
  if (!d) {
    logger.error(`No deployment named "${deploymentName}" found.`)
    process.exit(1)
  }

  const accountId = process.env['CLOUDFLARE_ACCOUNT_ID'] ?? d.accountId
  const apiToken = process.env['CLOUDFLARE_API_TOKEN']

  if (!apiToken) {
    logger.error('CLOUDFLARE_API_TOKEN not set.')
    logger.dim('export CLOUDFLARE_API_TOKEN=your_token')
    process.exit(1)
  }

  logger.info(`Tailing logs for ${chalk.bold(d.name)} (Ctrl+C to stop)…`)
  logger.blank()

  // Delegate to wrangler tail which handles WebSocket auth
  const child = execa(
    'npx',
    ['wrangler', 'tail', d.scriptName, '--format', 'pretty'],
    {
      env: {
        ...process.env as Record<string, string>,
        CLOUDFLARE_API_TOKEN: apiToken,
        CLOUDFLARE_ACCOUNT_ID: accountId,
      },
      stdio: 'inherit',
    }
  )

  // Forward Ctrl+C
  process.on('SIGINT', () => {
    child.kill('SIGINT')
    process.exit(0)
  })

  await child
}
