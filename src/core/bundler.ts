/**
 * Bundles the user's MCP server + generated wrapper into a single
 * Cloudflare Workers-compatible file using esbuild.
 */

import * as esbuild from 'esbuild'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import os from 'os'
import type { ServerAnalysis } from './analyzer.js'

export interface BundleResult {
  /** Temp directory containing bundled output */
  outDir: string
  /** Path to the main worker bundle */
  workerFile: string
  /** Bundle size in bytes */
  sizeBytes: number
  /** SHA-256 hex digest of the bundle (for history/rollback dedup) */
  bundleHash: string
  /** Cleanup function */
  cleanup: () => void
}

const WARN_SIZE = 5 * 1024 * 1024   // 5MB
const MAX_SIZE  = 25 * 1024 * 1024  // 25MB (CF Worker limit)

export async function bundleServer(
  analysis: ServerAnalysis,
  workerWrapperCode: string,
  wranglerToml: string
): Promise<BundleResult> {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-deploy-'))

  // Write the generated worker wrapper to temp dir
  const wrapperPath = path.join(outDir, '_worker_wrapper.ts')
  fs.writeFileSync(wrapperPath, workerWrapperCode, 'utf-8')

  // Write wrangler.toml
  fs.writeFileSync(path.join(outDir, 'wrangler.toml'), wranglerToml, 'utf-8')

  const workerFile = path.join(outDir, 'worker.js')

  let buildResult: esbuild.BuildResult
  try {
    buildResult = await esbuild.build({
      entryPoints: [wrapperPath],
      bundle: true,
      outfile: workerFile,
      format: 'esm',
      platform: 'browser',   // CF Workers runtime
      target: 'es2022',
      minify: true,           // Reduce size + cold start latency
      sourcemap: false,
      // absWorkingDir = user's package root so their relative imports resolve correctly
      absWorkingDir: analysis.packageRoot,
      external: ['__STATIC_CONTENT_MANIFEST'],
      define: {
        'process.env.NODE_ENV': '"production"',
        // Polyfill CommonJS globals (some libs use them)
        '__dirname': '""',
        '__filename': '""',
      },
      // Map node: protocol to CF Workers compatible builtins
      alias: {
        'node:crypto':  'crypto',
        'node:buffer':  'buffer',
        'node:stream':  'stream',
        'node:util':    'util',
        'node:events':  'events',
        'node:assert':  'assert',
        'node:path':    'path-browserify',
      },
      logLevel: 'silent',
      metafile: false,
    })
  } catch (err: unknown) {
    // Clean up temp dir on failure
    fs.rmSync(outDir, { recursive: true, force: true })

    // Format esbuild errors into readable messages
    if (err && typeof err === 'object' && 'errors' in err) {
      const errors = (err as esbuild.BuildFailure).errors
      const formatted = errors
        .map(e => {
          const loc = e.location
            ? `${e.location.file}:${e.location.line}:${e.location.column}`
            : 'unknown location'
          return `  ${loc}\n  ${e.text}`
        })
        .join('\n\n')
      throw new Error(`Bundle failed:\n\n${formatted}`)
    }
    throw err
  }

  const bundleBytes = fs.readFileSync(workerFile)
  const sizeBytes = bundleBytes.length
  const bundleHash = crypto.createHash('sha256').update(bundleBytes).digest('hex')

  if (sizeBytes > MAX_SIZE) {
    fs.rmSync(outDir, { recursive: true, force: true })
    throw new Error(
      `Bundle size ${formatBytes(sizeBytes)} exceeds Cloudflare Worker limit (25MB).\n` +
      `Try removing unused dependencies or splitting into multiple workers.`
    )
  }

  return {
    outDir,
    workerFile,
    sizeBytes,
    bundleHash,
    cleanup: () => {
      try { fs.rmSync(outDir, { recursive: true, force: true }) } catch { /* ignore */ }
    },
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`
  return `${(bytes / 1024 / 1024).toFixed(2)}MB`
}

export { WARN_SIZE, MAX_SIZE }
