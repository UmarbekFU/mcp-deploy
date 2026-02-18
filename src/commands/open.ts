/**
 * `mcp-deploy open [name]` — open the deployment's /info page in a browser
 */

import chalk from 'chalk'
import { getDeployment, readProjectState } from '../utils/config.js'
import { logger } from '../utils/logger.js'

export async function runOpen(name?: string): Promise<void> {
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

  const infoUrl = `${d.url}/info`
  logger.info(`Opening ${chalk.cyan.underline(infoUrl)}`)

  // Dynamic import so the `open` package is only loaded at runtime
  const { default: open } = await import('open')
  await open(infoUrl)
}
