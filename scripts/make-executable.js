import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const cliPath = path.join(__dirname, '..', 'dist', 'cli.js')

if (fs.existsSync(cliPath)) {
  fs.chmodSync(cliPath, '755')
  console.log('✓ dist/cli.js is now executable')
}
