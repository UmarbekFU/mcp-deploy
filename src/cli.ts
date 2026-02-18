#!/usr/bin/env node

/**
 * mcp-deploy — One-command MCP server deployment
 *
 * Usage:
 *   mcp-deploy ./my-server              Deploy to Cloudflare Workers
 *   mcp-deploy ./my-server --name foo   Custom worker name
 *   mcp-deploy list                     List deployments
 *   mcp-deploy status [name]            Check deployment health
 *   mcp-deploy logs [name]              Tail live logs
 */

import { Command } from 'commander'
import chalk from 'chalk'
import { createRequire } from 'module'
import { runDeploy } from './commands/deploy.js'
import { runList } from './commands/list.js'
import { runStatus } from './commands/status.js'
import { runLogs } from './commands/logs.js'

const require = createRequire(import.meta.url)
const pkg = require('../package.json') as { version: string; description: string }

// ── Banner ────────────────────────────────────────────────────────────────────

function printBanner() {
  console.log()
  console.log(chalk.bold.cyan('  mcp-deploy') + chalk.dim(` v${pkg.version}`))
  console.log(chalk.dim('  Deploy MCP servers to Cloudflare Workers'))
  console.log()
}

// ── Program ───────────────────────────────────────────────────────────────────

const program = new Command()

program
  .name('mcp-deploy')
  .description(pkg.description)
  .version(pkg.version, '-v, --version')
  .addHelpText('afterAll', `
${chalk.bold('Examples:')}
  ${chalk.cyan('mcp-deploy ./my-server')}                 Deploy server to Cloudflare Workers
  ${chalk.cyan('mcp-deploy ./server.ts --name my-api')}   Deploy with a custom name
  ${chalk.cyan('mcp-deploy list')}                        List all deployments in this directory
  ${chalk.cyan('mcp-deploy status')}                      Check if deployed server is healthy
  ${chalk.cyan('mcp-deploy logs')}                        Tail live request logs

${chalk.bold('Required environment variables (Cloudflare):')}
  ${chalk.yellow('CLOUDFLARE_ACCOUNT_ID')}    Your Cloudflare account ID
  ${chalk.yellow('CLOUDFLARE_API_TOKEN')}     API token with "Edit Cloudflare Workers" permission

${chalk.bold('Export conventions — your server file must export one of:')}
  ${chalk.dim('export default server')}          A McpServer / Server instance
  ${chalk.dim('export const server = ...')}      Named server export
  ${chalk.dim('export default function() {...}')} Factory function (called once per connection)
  ${chalk.dim('export function createServer()')} Named factory function
`)

// ── deploy (default command) ──────────────────────────────────────────────────

program
  .command('deploy <server-path>', { isDefault: true })
  .description('Deploy an MCP server to Cloudflare Workers')
  .option('-n, --name <name>', 'Worker script name (default: inferred from server)')
  .option('--verbose', 'Show full wrangler output', false)
  .action(async (serverPath: string, opts: { name?: string; verbose: boolean }) => {
    printBanner()
    try {
      await runDeploy(serverPath, opts)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error('\n' + chalk.red('Error:') + ' ' + msg)
      if (opts.verbose && err instanceof Error && err.stack) {
        console.error(chalk.dim(err.stack))
      }
      process.exit(1)
    }
  })

// ── list ──────────────────────────────────────────────────────────────────────

program
  .command('list')
  .description('List all MCP server deployments in this directory')
  .action(() => {
    printBanner()
    runList()
  })

// ── status ────────────────────────────────────────────────────────────────────

program
  .command('status [name]')
  .description('Check health of a deployed MCP server')
  .action(async (name?: string) => {
    printBanner()
    try {
      await runStatus(name)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error('\n' + chalk.red('Error:') + ' ' + msg)
      process.exit(1)
    }
  })

// ── logs ──────────────────────────────────────────────────────────────────────

program
  .command('logs [name]')
  .description('Tail live request logs from a deployed MCP server')
  .action(async (name?: string) => {
    printBanner()
    try {
      await runLogs(name)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error('\n' + chalk.red('Error:') + ' ' + msg)
      process.exit(1)
    }
  })

// ── Parse ─────────────────────────────────────────────────────────────────────

program.parseAsync(process.argv)
