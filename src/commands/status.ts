import chalk from 'chalk'
import { getDeployment, readProjectState } from '../utils/config.js'
import { logger } from '../utils/logger.js'

export interface StatusCommandOptions {
  json?: boolean
}

export async function runStatus(name?: string, opts: StatusCommandOptions = {}): Promise<void> {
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
  logger.info(`Checking ${chalk.bold(d.name)}…`)

  // Ping health endpoint with 3 retries
  let httpStatus = 'unknown'
  let latencyMs = -1
  let healthy = false
  let lastErr = ''

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const start = Date.now()
      const res = await fetch(`${d.url}/health`, {
        headers: { Authorization: `Bearer ${d.apiKey}` },
        signal: AbortSignal.timeout(15_000),
      })
      latencyMs = Date.now() - start
      httpStatus = `${res.status} ${res.statusText}`
      healthy = res.ok
      break
    } catch (err: unknown) {
      lastErr = err instanceof Error ? err.message : String(err)
      if (attempt < 2) await new Promise(r => setTimeout(r, 2_000))
    }
  }

  if (!healthy && latencyMs < 0) httpStatus = lastErr

  if (opts.json) {
    logger.json({
      name: d.name,
      url: d.url,
      healthy,
      httpStatus,
      latencyMs: latencyMs >= 0 ? latencyMs : null,
      deployedAt: d.deployedAt,
      lastUpdated: d.lastUpdated,
    })
    return
  }

  const icon = healthy ? chalk.green('●') : chalk.red('●')
  const text = healthy ? chalk.green('Healthy') : chalk.red('Unreachable')

  logger.box([
    `${icon}  ${chalk.bold(d.name)} — ${text}`,
    '',
    `${chalk.dim('URL:')}       ${chalk.cyan.underline(d.url)}`,
    `${chalk.dim('Provider:')}  ${d.provider}`,
    `${chalk.dim('HTTP:')}      ${httpStatus}`,
    latencyMs >= 0 ? `${chalk.dim('Latency:')}   ${latencyMs}ms` : '',
    `${chalk.dim('Deployed:')}  ${new Date(d.deployedAt).toLocaleString()}`,
    `${chalk.dim('Updated:')}   ${new Date(d.lastUpdated).toLocaleString()}`,
  ].filter(Boolean))
}
