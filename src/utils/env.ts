/**
 * Auto-loads a .env file from the current working directory.
 * Silently skips if no .env exists.
 * Must be called before credential resolution.
 */

import { config } from 'dotenv'
import path from 'path'
import fs from 'fs'

let loaded = false

export function loadDotEnv(): void {
  if (loaded) return
  loaded = true

  const envPath = path.join(process.cwd(), '.env')
  if (!fs.existsSync(envPath)) return

  const result = config({ path: envPath, override: false })
  if (result.error) {
    // Non-fatal: just warn, don't crash
    process.stderr.write(`[mcp-deploy] Warning: failed to load .env — ${result.error.message}\n`)
  }
}
