#!/usr/bin/env node

/**
 * mcp-deploy v1.0.0 — One-command MCP server deployment
 *
 * Commands:
 *   mcp-deploy <path>              Deploy to Cloudflare Workers
 *   mcp-deploy update <path>      Redeploy (keeps existing API key)
 *   mcp-deploy remove [name]      Delete deployment
 *   mcp-deploy list               List all deployments
 *   mcp-deploy status [name]      Health check
 *   mcp-deploy logs [name]        Tail live logs
 *   mcp-deploy key show [name]    Print API key
 *   mcp-deploy key rotate [name]  Generate new API key
 *   mcp-deploy init <name>        Scaffold a new MCP server
 *   mcp-deploy config set/get     Manage global credentials
 */

import { Command } from 'commander'
import chalk from 'chalk'
import { createRequire } from 'module'
import { setJsonMode } from './utils/logger.js'
import { runDeploy } from './commands/deploy.js'
import { runList } from './commands/list.js'
import { runStatus } from './commands/status.js'
import { runLogs } from './commands/logs.js'
import { runRemove } from './commands/remove.js'
import { runUpdate } from './commands/update.js'
import { runKeyShow, runKeyRotate } from './commands/key.js'
import { runInit } from './commands/init.js'
import { runConfigSet, runConfigGet, runConfigList } from './commands/config-cmd.js'

const require = createRequire(import.meta.url)
const pkg = require('../package.json') as { version: string; description: string }

function banner() {
  console.log()
  console.log(chalk.bold.cyan('  mcp-deploy') + chalk.dim(` v${pkg.version}`))
  console.log(chalk.dim('  One-command deployment for MCP servers'))
  console.log()
}

function handleErr(err: unknown, verbose = false) {
  const msg = err instanceof Error ? err.message : String(err)
  console.error('\n' + chalk.red('Error:') + ' ' + msg)
  if (verbose && err instanceof Error && err.stack) {
    console.error(chalk.dim(err.stack.split('\n').slice(1).join('\n')))
  }
  process.exit(1)
}

// ── Root program ──────────────────────────────────────────────────────────────

const program = new Command()

program
  .name('mcp-deploy')
  .description(pkg.description)
  .version(pkg.version, '-v, --version')
  .option('--json', 'Output machine-readable JSON (for CI/CD)')
  .option('--verbose', 'Show detailed output including wrangler logs')
  .hook('preAction', (thisCommand) => {
    const opts = thisCommand.opts<{ json?: boolean }>()
    if (opts.json) setJsonMode(true)
  })
  .addHelpText('afterAll', `
${chalk.bold('Quick start:')}
  ${chalk.cyan('mcp-deploy init my-server')}            Scaffold a new MCP server
  ${chalk.cyan('mcp-deploy ./my-server')}               Deploy it to Cloudflare Workers
  ${chalk.cyan('mcp-deploy status')}                    Check it's alive
  ${chalk.cyan('mcp-deploy logs')}                      Watch live requests

${chalk.bold('Credentials (pick one):')}
  ${chalk.yellow('CLOUDFLARE_ACCOUNT_ID')} + ${chalk.yellow('CLOUDFLARE_API_TOKEN')} env vars
  .env file in your project root
  ${chalk.cyan('mcp-deploy config set cloudflare.accountId <id>')}

${chalk.bold('Export conventions (your server must export one of):')}
  ${chalk.dim('export default server')}          McpServer instance
  ${chalk.dim('export const server = ...')}      Named server
  ${chalk.dim('export default function() {}')}   Factory (called per connection)
  ${chalk.dim('export function createServer()')} Named factory
`)

// ── deploy ────────────────────────────────────────────────────────────────────

program
  .command('deploy <server-path>', { isDefault: true })
  .description('Deploy an MCP server to Cloudflare Workers')
  .option('-n, --name <name>', 'Worker script name (default: inferred from server)')
  .action(async (serverPath: string, cmdOpts: { name?: string }) => {
    banner()
    const root = program.opts<{ json?: boolean; verbose?: boolean }>()
    try {
      await runDeploy(serverPath, { ...cmdOpts, json: root.json, verbose: root.verbose })
    } catch (err) { handleErr(err, root.verbose) }
  })

// ── update ────────────────────────────────────────────────────────────────────

program
  .command('update <server-path>')
  .description('Redeploy an MCP server, keeping the existing API key')
  .option('-n, --name <name>', 'Worker script name')
  .action(async (serverPath: string, cmdOpts: { name?: string }) => {
    banner()
    const root = program.opts<{ json?: boolean; verbose?: boolean }>()
    try {
      await runUpdate(serverPath, { ...cmdOpts, json: root.json, verbose: root.verbose })
    } catch (err) { handleErr(err, root.verbose) }
  })

// ── remove ────────────────────────────────────────────────────────────────────

program
  .command('remove [name]')
  .description('Delete a deployed MCP server from Cloudflare')
  .option('-f, --force', 'Skip confirmation prompt')
  .action(async (name: string | undefined, cmdOpts: { force?: boolean }) => {
    banner()
    const root = program.opts<{ json?: boolean }>()
    try {
      await runRemove(name, { ...cmdOpts, json: root.json })
    } catch (err) { handleErr(err) }
  })

// ── list ──────────────────────────────────────────────────────────────────────

program
  .command('list')
  .description('List all MCP deployments in this directory')
  .action(() => {
    banner()
    runList()
  })

// ── status ────────────────────────────────────────────────────────────────────

program
  .command('status [name]')
  .description('Check health of a deployed MCP server')
  .action(async (name?: string) => {
    banner()
    const root = program.opts<{ json?: boolean }>()
    try {
      await runStatus(name, { json: root.json })
    } catch (err) { handleErr(err) }
  })

// ── logs ──────────────────────────────────────────────────────────────────────

program
  .command('logs [name]')
  .description('Tail live request logs from a deployed MCP server')
  .action(async (name?: string) => {
    banner()
    try {
      await runLogs(name)
    } catch (err) { handleErr(err) }
  })

// ── key ───────────────────────────────────────────────────────────────────────

const keyCmd = program.command('key').description('Manage MCP server API keys')

keyCmd
  .command('show [name]')
  .description('Print the API key for a deployment')
  .action((name?: string) => {
    banner()
    const root = program.opts<{ json?: boolean }>()
    runKeyShow(name, { json: root.json })
  })

keyCmd
  .command('rotate [name]')
  .description('Generate a new API key and update Cloudflare secret')
  .action(async (name?: string) => {
    banner()
    const root = program.opts<{ json?: boolean }>()
    try {
      await runKeyRotate(name, { json: root.json })
    } catch (err) { handleErr(err) }
  })

// ── init ──────────────────────────────────────────────────────────────────────

program
  .command('init <name>')
  .description('Scaffold a new MCP server, ready to deploy')
  .option('--no-install', 'Skip npm install')
  .action(async (name: string, cmdOpts: { install: boolean }) => {
    banner()
    try {
      await runInit(name, { install: cmdOpts.install })
    } catch (err) { handleErr(err) }
  })

// ── config ────────────────────────────────────────────────────────────────────

const configCmd = program.command('config').description('Manage global mcp-deploy configuration')

configCmd
  .command('set <key> <value>')
  .description('Set a config value (e.g. cloudflare.accountId)')
  .action((key: string, value: string) => {
    runConfigSet(key, value)
  })

configCmd
  .command('get <key>')
  .description('Get a config value')
  .action((key: string) => {
    runConfigGet(key)
  })

configCmd
  .command('list')
  .description('List all stored config values')
  .action(() => {
    runConfigList()
  })

// ── Parse ─────────────────────────────────────────────────────────────────────

program.parseAsync(process.argv)
