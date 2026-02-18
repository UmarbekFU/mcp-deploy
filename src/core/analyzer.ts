/**
 * Analyzes a local MCP server directory or file and extracts metadata
 * needed to generate the Cloudflare Worker wrapper.
 */

import fs from 'fs'
import path from 'path'

export type ExportConvention =
  | 'default-server'      // export default server
  | 'named-server'        // export const server = ...
  | 'default-factory'     // export default function createServer() { ... }
  | 'named-factory'       // export function createServer() { ... }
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
}

export function analyzeServer(serverPath: string): ServerAnalysis {
  const resolved = path.resolve(serverPath)

  if (!fs.existsSync(resolved)) {
    throw new Error(`Path does not exist: ${resolved}`)
  }

  // Resolve to file if directory
  let entryFile = resolved
  let packageRoot = resolved

  if (fs.statSync(resolved).isDirectory()) {
    packageRoot = resolved
    entryFile = resolveEntry(resolved)
  } else {
    packageRoot = findPackageRoot(resolved) ?? path.dirname(resolved)
  }

  const isTypeScript = entryFile.endsWith('.ts') || entryFile.endsWith('.mts')
  const source = fs.readFileSync(entryFile, 'utf-8')

  const exportConvention = detectExportConvention(source)
  const serverName = detectServerName(source)

  // Read package.json
  const pkgPath = path.join(packageRoot, 'package.json')
  let packageName = path.basename(packageRoot)
  let dependencies: Record<string, string> = {}

  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'))
    packageName = pkg.name ?? packageName
    dependencies = { ...pkg.dependencies, ...pkg.devDependencies }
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
  }
}

function resolveEntry(dir: string): string {
  // 1. Check package.json main field
  const pkgPath = path.join(dir, 'package.json')
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'))
    const candidates = [pkg.main, pkg.exports?.['.'], pkg.exports?.['./index']]
      .filter(Boolean)
      .map((p: string) => path.join(dir, p))
    for (const c of candidates) {
      if (fs.existsSync(c)) return c
    }
  }

  // 2. Common entry filenames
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
    `Tip: Pass the entry file directly: mcp-deploy ./my-server/src/index.ts`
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

function detectExportConvention(source: string): ExportConvention {
  // export default server / new McpServer(...)
  if (/export\s+default\s+(?:new\s+\w+|server\b)/.test(source)) return 'default-server'

  // export default function createServer / export default () =>
  if (/export\s+default\s+(?:function|async\s+function|\()/.test(source)) return 'default-factory'

  // export { server } or export const server =
  if (/export\s+(?:const|let|var)\s+server\b/.test(source) ||
      /export\s*\{[^}]*\bserver\b/.test(source)) return 'named-server'

  // export function createServer
  if (/export\s+(?:async\s+)?function\s+createServer\b/.test(source) ||
      /export\s+const\s+createServer\s*=/.test(source)) return 'named-factory'

  return 'unknown'
}

function detectServerName(source: string): string {
  // McpServer({ name: "foo" }) or new Server({ name: "foo" })
  const m = source.match(/(?:McpServer|new\s+Server)\s*\(\s*\{[^}]*name\s*:\s*["']([^"']+)["']/)
  return m?.[1] ?? 'mcp-server'
}
