import chalk from 'chalk'
import { getDeployment, readProjectState } from '../utils/config.js'
import { logger } from '../utils/logger.js'

export async function runStatus(name?: string): Promise<void> {
  // If no name given, use first deployment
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
    logger.dim('Run: mcp-deploy list')
    process.exit(1)
  }

  logger.blank()
  logger.info(`Checking status of ${chalk.bold(d.name)}…\n`)

  // Ping the health endpoint
  let httpStatus = 'unknown'
  let latencyMs = -1
  let healthy = false

  try {
    const start = Date.now()
    const res = await fetch(`${d.url}/health`, {
      headers: { Authorization: `Bearer ${d.apiKey}` },
      signal: AbortSignal.timeout(10_000),
    })
    latencyMs = Date.now() - start
    httpStatus = `${res.status} ${res.statusText}`
    healthy = res.ok
  } catch (err: unknown) {
    httpStatus = err instanceof Error ? err.message : String(err)
  }

  const statusIcon = healthy ? chalk.green('●') : chalk.red('●')
  const statusText = healthy ? chalk.green('Healthy') : chalk.red('Unreachable')

  logger.box([
    `${statusIcon}  ${chalk.bold(d.name)} — ${statusText}`,
    '',
    `${chalk.dim('URL:')}      ${chalk.cyan.underline(d.url)}`,
    `${chalk.dim('Provider:')} ${d.provider}`,
    `${chalk.dim('HTTP:')}     ${httpStatus}`,
    latencyMs >= 0 ? `${chalk.dim('Latency:')}  ${latencyMs}ms` : '',
    `${chalk.dim('Deployed:')} ${new Date(d.deployedAt).toLocaleString()}`,
    `${chalk.dim('Updated:')}  ${new Date(d.lastUpdated).toLocaleString()}`,
  ].filter(Boolean))
}
