import chalk from 'chalk'

const prefix = chalk.bold.cyan('mcp-deploy')

export const logger = {
  info: (msg: string) => console.log(`${prefix} ${chalk.white(msg)}`),
  success: (msg: string) => console.log(`${prefix} ${chalk.green('✓')} ${chalk.white(msg)}`),
  warn: (msg: string) => console.log(`${prefix} ${chalk.yellow('⚠')} ${chalk.yellow(msg)}`),
  error: (msg: string) => console.error(`${prefix} ${chalk.red('✗')} ${chalk.red(msg)}`),
  step: (n: number, total: number, msg: string) =>
    console.log(`${prefix} ${chalk.dim(`[${n}/${total}]`)} ${chalk.white(msg)}`),
  dim: (msg: string) => console.log(chalk.dim(`         ${msg}`)),
  blank: () => console.log(),
  box: (lines: string[]) => {
    const width = Math.max(...lines.map(l => l.length)) + 4
    const bar = chalk.dim('─'.repeat(width))
    console.log(`\n${bar}`)
    for (const line of lines) console.log(`  ${line}`)
    console.log(`${bar}\n`)
  },
}
