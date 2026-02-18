/**
 * `mcp-deploy config` — manage persistent global configuration.
 * Stored in ~/.config/mcp-deploy (via the `conf` package).
 *
 * Supported keys:
 *   cloudflare.accountId   — default CLOUDFLARE_ACCOUNT_ID
 *   cloudflare.apiToken    — default CLOUDFLARE_API_TOKEN
 */

import chalk from 'chalk'
import { globalConfig, getGlobalConfigValue, setGlobalConfigValue } from '../utils/config.js'
import { logger } from '../utils/logger.js'

const ALLOWED_KEYS = ['cloudflare.accountId', 'cloudflare.apiToken'] as const

export function runConfigSet(key: string, value: string): void {
  if (!ALLOWED_KEYS.includes(key as (typeof ALLOWED_KEYS)[number])) {
    logger.error(`Unknown config key: "${key}"`)
    logger.dim(`Valid keys: ${ALLOWED_KEYS.join(', ')}`)
    process.exit(1)
  }

  setGlobalConfigValue(key, value)

  // Mask token in output
  const display = key.includes('Token') || key.includes('token')
    ? value.slice(0, 6) + '…' + value.slice(-4)
    : value

  logger.success(`Set ${chalk.cyan(key)} = ${chalk.dim(display)}`)
  logger.dim(`Stored in: ${globalConfig.path}`)
}

export function runConfigGet(key: string): void {
  const value = getGlobalConfigValue(key)
  if (!value) {
    logger.warn(`No value set for ${chalk.cyan(key)}`)
    logger.dim(`Set it: mcp-deploy config set ${key} <value>`)
    return
  }

  const display = key.includes('Token') || key.includes('token')
    ? value.slice(0, 6) + '…' + value.slice(-4)
    : value

  console.log(`${chalk.cyan(key)} = ${display}`)
}

export function runConfigList(): void {
  const all = globalConfig.store
  logger.blank()

  if (!all.cloudflare) {
    logger.warn('No global config set.')
    logger.dim('Set credentials: mcp-deploy config set cloudflare.accountId <id>')
    return
  }

  logger.info(`Global config (${chalk.dim(globalConfig.path)}):\n`)

  const cf = all.cloudflare
  if (cf.accountId) {
    console.log(`  ${chalk.cyan('cloudflare.accountId')}  ${cf.accountId}`)
  }
  if (cf.apiToken) {
    const masked = cf.apiToken.slice(0, 6) + '…' + cf.apiToken.slice(-4)
    console.log(`  ${chalk.cyan('cloudflare.apiToken')}   ${masked}`)
  }
  console.log()
}
