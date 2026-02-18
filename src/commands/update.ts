/**
 * `mcp-deploy update <server-path>` — redeploy keeping the existing API key.
 * Wraps the deploy command with isUpdate=true logic (already handled in deploy.ts
 * when an existing record is found). This command is syntactic sugar + explicit intent.
 */

import chalk from 'chalk'
import path from 'path'
import { readProjectState } from '../utils/config.js'
import { runDeploy } from './deploy.js'
import { logger } from '../utils/logger.js'

export interface UpdateCommandOptions {
  name?: string
  verbose?: boolean
  json?: boolean
}

export async function runUpdate(serverPath: string, opts: UpdateCommandOptions): Promise<void> {
  // Find matching deployment to give a useful message
  const state = readProjectState()
  const existing = state.deployments.find(d =>
    opts.name ? d.name === opts.name : d.serverPath === path.resolve(serverPath)
  )

  if (existing) {
    logger.info(`Updating ${chalk.bold(existing.name)} — API key will be preserved`)
  } else {
    logger.warn('No existing deployment found — this will create a new one.')
  }

  // Deploy reuses the key automatically if a matching name/path exists
  await runDeploy(serverPath, { ...opts })
}
