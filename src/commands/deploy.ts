/**
 * `mcp-deploy <server-path>` — main deploy command.
 *
 * Flow:
 *   1. Analyze local MCP server
 *   2. Generate Cloudflare Worker wrapper + wrangler.toml
 *   3. Bundle with esbuild
 *   4. Deploy to Cloudflare (wrangler + CF API)
 *   5. Set API_KEY secret
 *   6. Print endpoint URL + curl example
 *   7. Save deployment record locally
 */

import ora from 'ora'
import chalk from 'chalk'
import path from 'path'
import { analyzeServer } from '../core/analyzer.js'
import { bundleServer } from '../core/bundler.js'
import { generateWorkerCode, generateWranglerToml } from '../providers/cloudflare/templates/worker.js'
import {
  deployCloudflareworker,
  resolveCredentials,
} from '../providers/cloudflare/deployer.js'
import { generateApiKey } from '../auth/tokens.js'
import { upsertDeployment } from '../utils/config.js'
import { logger } from '../utils/logger.js'

export interface DeployCommandOptions {
  name?: string
  verbose?: boolean
}

export async function runDeploy(serverPath: string, opts: DeployCommandOptions): Promise<void> {
  logger.blank()
  logger.info(`Deploying ${chalk.bold(serverPath)} to Cloudflare Workers`)
  logger.blank()

  const STEPS = 5
  let bundle: Awaited<ReturnType<typeof bundleServer>> | null = null

  try {
    // ── Step 1: Analyze ─────────────────────────────────────────────────────
    const s1 = ora({ text: 'Analyzing MCP server…', prefixText: chalk.dim('[1/5]') }).start()
    let analysis: Awaited<ReturnType<typeof analyzeServer>>
    try {
      analysis = analyzeServer(serverPath)
      s1.succeed(`Found server: ${chalk.cyan(analysis.entryRelative)} (${analysis.exportConvention})`)
    } catch (err) {
      s1.fail('Server analysis failed')
      throw err
    }

    // Resolve credentials early so we fail fast before doing any work
    const credentials = resolveCredentials()

    // ── Step 2: Generate wrapper ─────────────────────────────────────────────
    const s2 = ora({ text: 'Generating Cloudflare Worker wrapper…', prefixText: chalk.dim('[2/5]') }).start()

    const scriptName = sanitizeScriptName(opts.name ?? analysis.serverName)
    const importPath = './' + path.basename(analysis.entryFile).replace(/\.(ts|mts)$/, '.js')

    const workerCode = generateWorkerCode({
      serverImportPath: importPath,
      exportConvention: analysis.exportConvention,
      scriptName,
    })

    const wranglerToml = generateWranglerToml({
      scriptName,
      accountId: credentials.accountId,
    })

    s2.succeed(`Worker wrapper generated (script: ${chalk.cyan(scriptName)})`)

    // ── Step 3: Bundle ───────────────────────────────────────────────────────
    const s3 = ora({ text: 'Bundling with esbuild…', prefixText: chalk.dim('[3/5]') }).start()
    try {
      bundle = await bundleServer(analysis, workerCode, wranglerToml)
      s3.succeed(`Bundle complete → ${chalk.dim(bundle.workerFile)}`)
    } catch (err) {
      s3.fail('Bundle failed')
      throw err
    }

    // ── Step 4: Deploy ───────────────────────────────────────────────────────
    const s4 = ora({ text: 'Deploying to Cloudflare Workers…', prefixText: chalk.dim('[4/5]') }).start()
    const apiKey = generateApiKey()
    let deployResult: Awaited<ReturnType<typeof deployCloudflareworker>>
    try {
      deployResult = await deployCloudflareworker({
        scriptName,
        bundle,
        apiKey,
        credentials,
        wranglerTomlPath: path.join(bundle.outDir, 'wrangler.toml'),
        verbose: opts.verbose,
      })
      s4.succeed(`Deployed to ${chalk.cyan(deployResult.url)}`)
    } catch (err) {
      s4.fail('Deployment failed')
      throw err
    }

    // ── Step 5: Save record ──────────────────────────────────────────────────
    const s5 = ora({ text: 'Saving deployment record…', prefixText: chalk.dim('[5/5]') }).start()
    const now = new Date().toISOString()
    upsertDeployment({
      name: scriptName,
      serverPath: path.resolve(serverPath),
      provider: 'cloudflare',
      url: deployResult.url,
      apiKey,
      accountId: credentials.accountId,
      scriptName,
      deployedAt: now,
      lastUpdated: now,
    })
    s5.succeed('Deployment record saved to .mcp-deploy/state.json')

    // ── Success output ───────────────────────────────────────────────────────
    logger.blank()
    logger.box([
      chalk.bold.green('Deployment successful!'),
      '',
      `${chalk.dim('URL')}      ${chalk.cyan.underline(deployResult.url)}`,
      `${chalk.dim('API Key')}  ${chalk.yellow(apiKey)}`,
      '',
      chalk.dim('Connect with MCP client:'),
      chalk.white(`  Transport:  sse`),
      chalk.white(`  URL:        ${deployResult.url}/sse`),
      chalk.white(`  Header:     Authorization: Bearer ${apiKey}`),
      '',
      chalk.dim('Test with curl:'),
      chalk.white(`  curl -N -H "Authorization: Bearer ${apiKey}" \\`),
      chalk.white(`       ${deployResult.url}/sse`),
      '',
      chalk.dim('The API key is stored in .mcp-deploy/state.json (excluded from git).'),
    ])

  } finally {
    bundle?.cleanup()
  }
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function sanitizeScriptName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 63) // CF script name max length
}
