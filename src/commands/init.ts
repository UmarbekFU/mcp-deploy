/**
 * `mcp-deploy init <name>` — scaffold a new MCP server directory
 * with the correct export convention, ready to deploy immediately.
 */

import chalk from 'chalk'
import fs from 'fs'
import path from 'path'
import { execa } from 'execa'
import ora from 'ora'
import { logger } from '../utils/logger.js'

export interface InitCommandOptions {
  install?: boolean   // Auto-run npm install (default: true)
}

const SERVER_TEMPLATE = (name: string) => `import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

const server = new McpServer({
  name: '${name}',
  version: '1.0.0',
})

// ── Tools ─────────────────────────────────────────────────────────────────────

server.tool(
  'echo',
  'Echo back a message',
  { message: z.string().describe('Message to echo') },
  async ({ message }) => ({
    content: [{ type: 'text' as const, text: \`Echo: \${message}\` }],
  })
)

server.tool(
  'timestamp',
  'Return the current UTC timestamp',
  {},
  async () => ({
    content: [{ type: 'text' as const, text: new Date().toISOString() }],
  })
)

// ── Export ───────────────────────────────────────────────────────────────────
// mcp-deploy requires this export convention. Do not remove.
export default server
`

const PKG_TEMPLATE = (name: string) => JSON.stringify({
  name,
  version: '1.0.0',
  description: `${name} — MCP server`,
  type: 'module',
  main: 'src/index.ts',
  scripts: {
    build: 'tsc',
    typecheck: 'tsc --noEmit',
  },
  dependencies: {
    '@modelcontextprotocol/sdk': '^1.10.2',
    zod: '^3.23.8',
  },
  devDependencies: {
    '@types/node': '^22.10.7',
    typescript: '^5.7.3',
  },
}, null, 2)

const TSCONFIG_TEMPLATE = JSON.stringify({
  compilerOptions: {
    target: 'ES2022',
    module: 'NodeNext',
    moduleResolution: 'NodeNext',
    strict: true,
    esModuleInterop: true,
    skipLibCheck: true,
    outDir: './dist',
    rootDir: './src',
  },
  include: ['src/**/*'],
}, null, 2)

const GITIGNORE_TEMPLATE = `node_modules/
dist/
.mcp-deploy/
`

export async function runInit(name: string, opts: InitCommandOptions = {}): Promise<void> {
  const targetDir = path.resolve(name)

  if (fs.existsSync(targetDir)) {
    logger.error(`Directory already exists: ${targetDir}`)
    logger.dim('Choose a different name or remove the existing directory.')
    process.exit(1)
  }

  logger.blank()
  logger.info(`Initializing new MCP server: ${chalk.bold(name)}`)
  logger.blank()

  // Create directory structure
  const srcDir = path.join(targetDir, 'src')
  fs.mkdirSync(srcDir, { recursive: true })

  fs.writeFileSync(path.join(targetDir, 'package.json'), PKG_TEMPLATE(name))
  fs.writeFileSync(path.join(targetDir, 'tsconfig.json'), TSCONFIG_TEMPLATE)
  fs.writeFileSync(path.join(targetDir, '.gitignore'), GITIGNORE_TEMPLATE)
  fs.writeFileSync(path.join(srcDir, 'index.ts'), SERVER_TEMPLATE(name))

  logger.success(`Created ${chalk.cyan(name)}/`)
  logger.dim(`  ${name}/package.json`)
  logger.dim(`  ${name}/tsconfig.json`)
  logger.dim(`  ${name}/.gitignore`)
  logger.dim(`  ${name}/src/index.ts   ← your MCP server`)

  // Optional: npm install
  const shouldInstall = opts.install !== false
  if (shouldInstall) {
    logger.blank()
    const spinner = ora('Installing dependencies…').start()
    try {
      await execa('npm', ['install'], { cwd: targetDir })
      spinner.succeed('Dependencies installed')
    } catch {
      spinner.warn('npm install failed — run it manually')
    }
  }

  logger.blank()
  logger.box([
    chalk.bold.green(`${name} ready to deploy!`),
    '',
    chalk.dim('Next steps:'),
    chalk.white(`  1. Edit ${chalk.cyan(`${name}/src/index.ts`)} — add your tools & resources`),
    chalk.white(`  2. ${chalk.cyan(`mcp-deploy ./${name}`)}  — deploy to Cloudflare Workers`),
    '',
    chalk.dim('The server has 2 built-in tools to test with:'),
    chalk.white('  echo       — echoes any message back'),
    chalk.white('  timestamp  — returns current UTC time'),
  ])
}
