import chalk from 'chalk'

const prefix = chalk.bold.cyan('mcp-deploy')

// Strip ANSI escape codes before measuring string width for box drawing
function visibleLength(s: string): number {
  return s.replace(/\u001b\[[0-9;]*m/g, '').length
}

let jsonMode = false

export function setJsonMode(on: boolean) {
  jsonMode = on
}

export const logger = {
  info: (msg: string) => {
    if (!jsonMode) console.log(`${prefix} ${chalk.white(msg)}`)
  },
  success: (msg: string) => {
    if (!jsonMode) console.log(`${prefix} ${chalk.green('✓')} ${chalk.white(msg)}`)
  },
  warn: (msg: string) => {
    if (!jsonMode) console.log(`${prefix} ${chalk.yellow('⚠')} ${chalk.yellow(msg)}`)
  },
  error: (msg: string) => {
    // Always print errors, even in JSON mode (goes to stderr)
    console.error(`${prefix} ${chalk.red('✗')} ${chalk.red(msg)}`)
  },
  step: (n: number, total: number, msg: string) => {
    if (!jsonMode) console.log(`${prefix} ${chalk.dim(`[${n}/${total}]`)} ${chalk.white(msg)}`)
  },
  dim: (msg: string) => {
    if (!jsonMode) console.log(chalk.dim(`         ${msg}`))
  },
  blank: () => {
    if (!jsonMode) console.log()
  },
  box: (lines: string[]) => {
    if (jsonMode) return
    const width = Math.max(...lines.map(l => visibleLength(l))) + 4
    const bar = chalk.dim('─'.repeat(width))
    console.log(`\n${bar}`)
    for (const line of lines) console.log(`  ${line}`)
    console.log(`${bar}\n`)
  },
  json: (data: unknown) => {
    if (jsonMode) console.log(JSON.stringify(data, null, 2))
  },
}
