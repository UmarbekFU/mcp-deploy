/**
 * Analyzes a local MCP server directory or file and extracts metadata
 * needed to generate the Cloudflare Worker wrapper.
 */

import fs from 'fs'
import path from 'path'

export type ExportConvention =
  | 'default-server'    // export default server
  | 'named-server'      // export const server = ...
  | 'default-factory'   // export default function createServer() { ... }
  | 'named-factory'     // export function createServer() { ... }
  | 'unknown'

export interface ServerAnalysis {
  /** Absolute path to the entry file */
  entryFile: string
  /** Resolved module path relative to the project root */
  entryRelative: string
  /** Detected export convention */
  exportConvention: ExportConvention
  /** Whether the project uses TypeScript */
  isTypeScript: boolean
  /** Package name from package.json */
  packageName: string
  /** MCP server name (from McpServer constructor if detectable) */
  serverName: string
  /** Dependencies listed in package.json */
  dependencies: Record<string, string>
  /** Package.json root */
  packageRoot: string
  /** Warning messages for the user */
  warnings: string[]
}

export function analyzeServer(serverPath: string): ServerAnalysis {
  const resolved = path.resolve(serverPath)

  if (!fs.existsSync(resolved)) {
    throw new Error(`Path does not exist: ${resolved}`)
  }

  let entryFile = resolved
  let packageRoot: string

  if (fs.statSync(resolved).isDirectory()) {
    packageRoot = resolved
    entryFile = resolveEntry(resolved)
  } else {
    packageRoot = findPackageRoot(resolved) ?? path.dirname(resolved)
  }

  const isTypeScript = entryFile.endsWith('.ts') || entryFile.endsWith('.mts')
  const source = fs.readFileSync(entryFile, 'utf-8')
  // Strip single-line comments before regex matching
  const strippedSource = source.replace(/\/\/[^\n]*/g, '')

  const exportConvention = detectExportConvention(strippedSource)
  const serverName = detectServerName(strippedSource)
  const warnings: string[] = []

  if (exportConvention === 'unknown') {
    warnings.push(
      `Could not detect a known MCP export convention in ${path.basename(entryFile)}.\n` +
      `  Supported exports: export default server | export const server | ` +
      `export default function() | export function createServer()\n` +
      `  The deployment may fail if the server is not exported correctly.`
    )
  }

  // Read package.json
  const pkgPath = path.join(packageRoot, 'package.json')
  let packageName = path.basename(packageRoot)
  let dependencies: Record<string, string> = {}

  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'))
      packageName = pkg.name ?? packageName
      dependencies = { ...pkg.dependencies, ...pkg.devDependencies }
    } catch {
      warnings.push(`Could not parse ${pkgPath} — skipping dependency analysis.`)
    }
  }

  return {
    entryFile,
    entryRelative: path.relative(packageRoot, entryFile),
    exportConvention,
    isTypeScript,
    packageName,
    serverName,
    dependencies,
    packageRoot,
    warnings,
  }
}

function resolveEntry(dir: string): string {
  const pkgPath = path.join(dir, 'package.json')
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'))
      const candidates = [pkg.main, pkg.exports?.['.'], pkg.exports?.['./index']]
        .filter(Boolean)
        .map((p: string) => path.join(dir, p))
      for (const c of candidates) {
        if (fs.existsSync(c)) return c
      }
    } catch {
      // Ignore malformed package.json; fall through to name-based search
    }
  }

  const names = [
    'index.ts', 'index.mts', 'index.js', 'index.mjs',
    'server.ts', 'server.mts', 'server.js', 'server.mjs',
    'src/index.ts', 'src/index.mts', 'src/index.js',
    'src/server.ts', 'src/server.mts', 'src/server.js',
  ]
  for (const name of names) {
    const p = path.join(dir, name)
    if (fs.existsSync(p)) return p
  }

  throw new Error(
    `Could not find MCP server entry point in ${dir}.\n` +
    `Tried: ${names.join(', ')}\n\n` +
    `Tip: Pass the entry file directly:\n` +
    `  mcp-deploy ./my-server/src/index.ts`
  )
}

function findPackageRoot(file: string): string | null {
  let dir = path.dirname(file)
  while (dir !== path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir
    dir = path.dirname(dir)
  }
  return null
}

export function detectExportConvention(source: string): ExportConvention {
  // export default server / export default new McpServer(...)
  if (/export\s+default\s+(?:new\s+\w+|server\b)/.test(source)) return 'default-server'

  // export default function / export default async function / export default () =>
  if (/export\s+default\s+(?:async\s+)?(?:function|\()/.test(source)) return 'default-factory'

  // export const server = / export let server = / export { server }
  if (/export\s+(?:const|let|var)\s+server\b/.test(source) ||
      /export\s*\{[^}]*\bserver\b/.test(source)) return 'named-server'

  // export function createServer / export const createServer =
  if (/export\s+(?:async\s+)?function\s+createServer\b/.test(source) ||
      /export\s+const\s+createServer\s*=/.test(source)) return 'named-factory'

  return 'unknown'
}

export function detectServerName(source: string): string {
  const m = source.match(/(?:McpServer|new\s+Server)\s*\(\s*\{[^}]*name\s*:\s*["'`]([^"'`]+)["'`]/)
  return m?.[1] ?? 'mcp-server'
}
