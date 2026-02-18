/**
 * Bundles the user's MCP server + generated wrapper into a single
 * Cloudflare Workers-compatible file using esbuild.
 */

import * as esbuild from 'esbuild'
import fs from 'fs'
import path from 'path'
import os from 'os'
import type { ServerAnalysis } from './analyzer.js'

export interface BundleResult {
  /** Temp directory containing bundled output */
  outDir: string
  /** Path to the main worker bundle */
  workerFile: string
  /** Cleanup function */
  cleanup: () => void
}

export async function bundleServer(
  analysis: ServerAnalysis,
  workerWrapperCode: string,
  wranglerToml: string
): Promise<BundleResult> {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-deploy-'))

  // Write the generated worker wrapper
  const wrapperPath = path.join(outDir, '_worker_wrapper.ts')
  fs.writeFileSync(wrapperPath, workerWrapperCode, 'utf-8')

  // Write wrangler.toml
  fs.writeFileSync(path.join(outDir, 'wrangler.toml'), wranglerToml, 'utf-8')

  // Bundle user server + wrapper into one file
  const workerFile = path.join(outDir, 'worker.js')

  await esbuild.build({
    entryPoints: [wrapperPath],
    bundle: true,
    outfile: workerFile,
    format: 'esm',
    platform: 'browser',  // CF Workers = browser-like globals
    target: 'es2022',
    minify: false,         // Keep readable for debugging
    sourcemap: false,
    // Resolve user's server relative to their package root
    absWorkingDir: analysis.packageRoot,
    // CF Workers builtins — don't bundle
    external: ['__STATIC_CONTENT_MANIFEST'],
    define: {
      'process.env.NODE_ENV': '"production"',
    },
    // Node.js built-ins that CF Workers support via compatibility flags
    alias: {
      'node:crypto': 'crypto',
      'node:buffer': 'buffer',
      'node:stream': 'stream',
      'node:util': 'util',
    },
    logLevel: 'silent',
  })

  return {
    outDir,
    workerFile,
    cleanup: () => fs.rmSync(outDir, { recursive: true, force: true }),
  }
}
