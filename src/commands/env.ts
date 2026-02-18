/**
 * `mcp-deploy env` — manage environment variables for a deployed worker.
 *
 *   mcp-deploy env set <name> KEY=value
 *   mcp-deploy env list <name>
 *   mcp-deploy env rm <name> KEY
 *
 * Variables are stored as Cloudflare Worker secrets (encrypted at rest).
 * USER_* variables are passed through to factory-style servers at startup.
 */

import chalk from 'chalk'
import ora from 'ora'
import { getDeployment, readProjectState } from '../utils/config.js'
import {
  resolveCredentials,
  setWorkerEnvVar,
  deleteWorkerEnvVar,
  listWorkerEnvVars,
} from '../providers/cloudflare/deployer.js'
import { loadDotEnv } from '../utils/env.js'
import { logger } from '../utils/logger.js'

const KEY_RE = /^[A-Z_][A-Z0-9_]*$/

// ── env set ───────────────────────────────────────────────────────────────────

export async function runEnvSet(name: string, keyValue: string): Promise<void> {
  loadDotEnv()

  const eqIdx = keyValue.indexOf('=')
  if (eqIdx < 1) {
    logger.error(`Invalid format. Use: mcp-deploy env set <name> KEY=value`)
    process.exit(1)
  }

  const key = keyValue.slice(0, eqIdx)
  const value = keyValue.slice(eqIdx + 1)

  if (!KEY_RE.test(key)) {
    logger.error(`Invalid env key "${key}" — must match [A-Z_][A-Z0-9_]*`)
    process.exit(1)
  }

  const d = resolveDeployment(name)
  const spinner = ora(`Setting ${chalk.cyan(key)} on ${chalk.bold(d.name)}…`).start()

  try {
    const credentials = resolveCredentials({ accountId: d.accountId })
    await setWorkerEnvVar(credentials, d.scriptName, key, value)
    spinner.succeed(`${chalk.cyan(key)} set on ${chalk.bold(d.name)}`)
    logger.dim('The variable is encrypted and stored as a Worker secret.')
  } catch (err) {
    spinner.fail('Failed to set env variable')
    throw err
  }
}

// ── env list ──────────────────────────────────────────────────────────────────

export async function runEnvList(name: string): Promise<void> {
  loadDotEnv()

  const d = resolveDeployment(name)
  const credentials = resolveCredentials({ accountId: d.accountId })
  const vars = await listWorkerEnvVars(credentials, d.scriptName)

  logger.blank()
  logger.info(`Secrets on ${chalk.bold(d.name)}:\n`)

  if (vars.length === 0) {
    logger.dim('  No secrets set.')
    logger.blank()
    return
  }

  // Split system vs user-defined
  const system = vars.filter(v => !v.name.startsWith('USER_') && v.name !== 'API_KEY')
  const user   = vars.filter(v => v.name.startsWith('USER_'))
  const apiKey = vars.find(v => v.name === 'API_KEY')

  if (apiKey) {
    console.log(`  ${chalk.dim('API_KEY')}    ${chalk.dim('*** (auth key — use mcp-deploy key show)')}`)
  }
  for (const v of system) {
    console.log(`  ${chalk.cyan(v.name.padEnd(20))} ${chalk.dim('***')}`)
  }
  if (user.length > 0) {
    console.log()
    console.log(chalk.dim('  USER_* (passed to factory servers):'))
    for (const v of user) {
      console.log(`  ${chalk.cyan(v.name.padEnd(20))} ${chalk.dim('***')}`)
    }
  }
  console.log()
}

// ── env rm ────────────────────────────────────────────────────────────────────

export async function runEnvRm(name: string, key: string): Promise<void> {
  loadDotEnv()

  const d = resolveDeployment(name)
  const spinner = ora(`Removing ${chalk.cyan(key)} from ${chalk.bold(d.name)}…`).start()

  try {
    const credentials = resolveCredentials({ accountId: d.accountId })
    await deleteWorkerEnvVar(credentials, d.scriptName, key)
    spinner.succeed(`${chalk.cyan(key)} removed from ${chalk.bold(d.name)}`)
  } catch (err) {
    spinner.fail(`Failed to remove ${key}`)
    throw err
  }
}

// ── Helper ────────────────────────────────────────────────────────────────────

function resolveDeployment(name: string) {
  const d = getDeployment(name)
  if (d) return d

  // Try first deployment as fallback
  const state = readProjectState()
  if (!name && state.deployments.length === 1) return state.deployments[0]!

  logger.error(`No deployment named "${name}" found.`)
  logger.dim('Run: mcp-deploy list')
  process.exit(1)
}
