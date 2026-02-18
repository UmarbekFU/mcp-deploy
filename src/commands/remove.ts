import chalk from 'chalk'
import readline from 'readline'
import { getDeployment, removeDeployment, readProjectState } from '../utils/config.js'
import { deleteWorker, resolveCredentials } from '../providers/cloudflare/deployer.js'
import { loadDotEnv } from '../utils/env.js'
import { logger } from '../utils/logger.js'

export interface RemoveCommandOptions {
  force?: boolean
  json?: boolean
  preview?: boolean
}

export async function runRemove(name?: string, opts: RemoveCommandOptions = {}): Promise<void> {
  loadDotEnv()

  // --preview: bulk-remove all preview deployments for a base name
  if (opts.preview && name) {
    const state = readProjectState()
    const previews = state.deployments.filter(d => d.isPreview && d.previewOf === name)
    if (previews.length === 0) {
      logger.warn(`No preview deployments found for "${name}".`)
      return
    }
    logger.info(`Removing ${previews.length} preview(s) for ${chalk.bold(name)}…`)
    const credentials = resolveCredentials({ accountId: previews[0]!.accountId })
    const removed: string[] = []
    for (const p of previews) {
      try {
        await deleteWorker(credentials, p.scriptName)
        removeDeployment(p.name)
        removed.push(p.name)
        logger.success(`Removed preview: ${chalk.cyan(p.name)}`)
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        logger.warn(`Could not remove ${p.name}: ${msg}`)
      }
    }
    if (opts.json) logger.json({ success: true, removed })
    return
  }

  let deploymentName = name
  if (!deploymentName) {
    const state = readProjectState()
    if (state.deployments.length === 0) {
      logger.warn('No deployments found.')
      return
    }
    if (state.deployments.length === 1) {
      deploymentName = state.deployments[0]!.name
    } else {
      logger.error('Multiple deployments found — specify a name: mcp-deploy remove <name>')
      logger.dim('Run: mcp-deploy list')
      process.exit(1)
    }
  }

  const d = getDeployment(deploymentName)
  if (!d) {
    logger.error(`No deployment named "${deploymentName}" found.`)
    process.exit(1)
  }

  // Confirm unless --force
  if (!opts.force) {
    const confirmed = await confirm(
      `Remove ${chalk.bold(d.name)} (${chalk.cyan(d.url)})? This cannot be undone. [y/N] `
    )
    if (!confirmed) {
      logger.info('Aborted.')
      return
    }
  }

  logger.blank()
  logger.info(`Removing ${chalk.bold(d.name)}…`)

  // Delete CF Worker
  try {
    const credentials = resolveCredentials({ accountId: d.accountId })
    await deleteWorker(credentials, d.scriptName)
    logger.success('Cloudflare Worker deleted')
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    logger.warn(`Could not delete from Cloudflare: ${msg}`)
    logger.dim('Removing local record anyway.')
  }

  // Remove local record
  removeDeployment(deploymentName)
  logger.success('Local deployment record removed')

  if (opts.json) {
    logger.json({ success: true, removed: deploymentName })
  } else {
    logger.blank()
    logger.success(`${chalk.bold(d.name)} removed successfully.`)
  }
}

function confirm(prompt: string): Promise<boolean> {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
    rl.question(prompt, answer => {
      rl.close()
      resolve(answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes')
    })
  })
}
