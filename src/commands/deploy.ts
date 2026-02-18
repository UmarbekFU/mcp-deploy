/**
 * `mcp-deploy <server-path>` — main deploy command (v1.0)
 *
 * Flow:
 *   1. Load .env, resolve credentials
 *   2. Analyze local MCP server (detect entry, export convention, warnings)
 *   3. Generate Worker wrapper + wrangler.toml (absolute entry path)
 *   4. Bundle with esbuild, report size
 *   5. Pre-flight credential check + wrangler deploy + set secret
 *   6. Save deployment record, print success box
 */

import ora from 'ora'
import chalk from 'chalk'
import path from 'path'
import { loadDotEnv } from '../utils/env.js'
import { analyzeServer } from '../core/analyzer.js'
import { bundleServer, formatBytes, WARN_SIZE } from '../core/bundler.js'
import { generateWorkerCode, generateWranglerToml } from '../providers/cloudflare/templates/worker.js'
import { deployCloudflareworker, resolveCredentials } from '../providers/cloudflare/deployer.js'
import { generateApiKey } from '../auth/tokens.js'
import { upsertDeployment, getDeployment, globalConfig } from '../utils/config.js'
import { logger } from '../utils/logger.js'

export interface DeployCommandOptions {
  name?: string
  verbose?: boolean
  json?: boolean
}

export async function runDeploy(serverPath: string, opts: DeployCommandOptions): Promise<void> {
  loadDotEnv()

  logger.blank()
  logger.info(`Deploying ${chalk.bold(serverPath)} → Cloudflare Workers`)
  logger.blank()

  let bundle: Awaited<ReturnType<typeof bundleServer>> | null = null

  try {
    // ── Step 1: Analyze ───────────────────────────────────────────────────────
    const s1 = ora({ text: 'Analyzing MCP server…', prefixText: chalk.dim('[1/5]') }).start()
    let analysis: ReturnType<typeof analyzeServer>
    try {
      analysis = analyzeServer(serverPath)
      s1.succeed(
        `Server: ${chalk.cyan(analysis.entryRelative)} ` +
        chalk.dim(`(${analysis.exportConvention})`)
      )
    } catch (err) {
      s1.fail('Analysis failed')
      throw err
    }

    // Surface warnings after analysis
    for (const w of analysis.warnings) logger.warn(w)

    // Resolve credentials (env → .env → global config)
    const cfConfig = globalConfig.get('cloudflare')
    const credentials = resolveCredentials({
      accountId: cfConfig?.accountId,
      apiToken:  cfConfig?.apiToken,
    })

    // ── Step 2: Generate wrapper ──────────────────────────────────────────────
    const s2 = ora({ text: 'Generating Worker wrapper…', prefixText: chalk.dim('[2/5]') }).start()

    const scriptName = sanitizeScriptName(opts.name ?? analysis.serverName)
    const existing = getDeployment(scriptName)
    const isUpdate = !!existing

    const workerCode = generateWorkerCode({
      serverEntryPath: analysis.entryFile,   // ← absolute path (fixes import bug)
      exportConvention: analysis.exportConvention,
      scriptName,
      serverName: analysis.serverName,
    })

    const wranglerToml = generateWranglerToml({
      scriptName,
      accountId: credentials.accountId,
      isUpdate,
    })

    s2.succeed(
      `Wrapper ready — script: ${chalk.cyan(scriptName)}` +
      (isUpdate ? chalk.dim(' (update)') : chalk.dim(' (new)'))
    )

    // ── Step 3: Bundle ────────────────────────────────────────────────────────
    const s3 = ora({ text: 'Bundling with esbuild…', prefixText: chalk.dim('[3/5]') }).start()
    try {
      bundle = await bundleServer(analysis, workerCode, wranglerToml)
      const sizeStr = formatBytes(bundle.sizeBytes)
      const sizeWarning = bundle.sizeBytes > WARN_SIZE ? chalk.yellow(` ⚠ ${sizeStr}`) : chalk.dim(` ${sizeStr}`)
      s3.succeed(`Bundle complete${sizeWarning}`)
    } catch (err) {
      s3.fail('Bundle failed')
      throw err
    }

    // ── Step 4: Deploy ────────────────────────────────────────────────────────
    const s4 = ora({ text: 'Deploying to Cloudflare Workers…', prefixText: chalk.dim('[4/5]') }).start()
    const apiKey = isUpdate ? existing!.apiKey : generateApiKey()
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
      s4.succeed(`Live at ${chalk.cyan.underline(deployResult.url)}`)
    } catch (err) {
      s4.fail('Deploy failed')
      throw err
    }

    // ── Step 5: Save record ───────────────────────────────────────────────────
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
      deployedAt: existing?.deployedAt ?? now,
      lastUpdated: now,
    })
    s5.succeed('Deployment record saved (.mcp-deploy/state.json)')

    // ── Output ────────────────────────────────────────────────────────────────
    if (opts.json) {
      logger.json({
        success: true,
        name: scriptName,
        url: deployResult.url,
        apiKey,
        sseEndpoint: `${deployResult.url}/sse`,
      })
      return
    }

    logger.blank()
    logger.box([
      chalk.bold.green(`${isUpdate ? 'Update' : 'Deployment'} successful!`),
      '',
      `${chalk.dim('URL')}        ${chalk.cyan.underline(deployResult.url)}`,
      `${chalk.dim('API Key')}    ${chalk.yellow(apiKey)}`,
      '',
      chalk.dim('Add to your MCP client config:'),
      chalk.white(`  "transport": "sse"`),
      chalk.white(`  "url":       "${deployResult.url}/sse"`),
      chalk.white(`  "headers":   { "Authorization": "Bearer ${apiKey}" }`),
      '',
      chalk.dim('Quick test:'),
      chalk.white(`  curl -s -H "Authorization: Bearer ${apiKey}" ${deployResult.url}/info`),
      '',
      chalk.dim('API key stored in .mcp-deploy/state.json (git-excluded). Retrieve: mcp-deploy key show'),
    ])

  } finally {
    bundle?.cleanup()
  }
}

function sanitizeScriptName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 63)
}
