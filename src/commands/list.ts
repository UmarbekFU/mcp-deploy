import chalk from 'chalk'
import { readProjectState } from '../utils/config.js'
import { logger } from '../utils/logger.js'

export function runList(): void {
  const state = readProjectState()

  if (state.deployments.length === 0) {
    logger.warn('No deployments found in this directory.')
    logger.dim('Run: mcp-deploy ./your-server')
    return
  }

  logger.blank()
  logger.info(`${state.deployments.length} deployment(s) found:\n`)

  for (const d of state.deployments) {
    console.log(`  ${chalk.bold.cyan(d.name)}`)
    console.log(`    ${chalk.dim('URL:')}      ${chalk.underline(d.url)}`)
    console.log(`    ${chalk.dim('Provider:')} ${d.provider}`)
    console.log(`    ${chalk.dim('Deployed:')} ${new Date(d.deployedAt).toLocaleString()}`)
    console.log(`    ${chalk.dim('Updated:')}  ${new Date(d.lastUpdated).toLocaleString()}`)
    console.log()
  }
}
