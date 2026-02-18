/**
 * `mcp-deploy completion <shell>` — print shell completion script
 *
 *   mcp-deploy completion bash  >> ~/.bash_completion.d/mcp-deploy
 *   mcp-deploy completion zsh   >> ~/.zfunc/_mcp-deploy
 *   mcp-deploy completion fish  >> ~/.config/fish/completions/mcp-deploy.fish
 */

import { logger } from '../utils/logger.js'

const COMMANDS = [
  'deploy', 'update', 'remove', 'list', 'status', 'logs',
  'key', 'init', 'config', 'env', 'rollback', 'doctor', 'open', 'completion',
]

const BASH_COMPLETION = `
# mcp-deploy bash completion
_mcp_deploy_completion() {
  local cur prev words cword
  _init_completion || return

  local commands="${COMMANDS.join(' ')}"

  if [[ \${cword} -eq 1 ]]; then
    COMPREPLY=( \$(compgen -W "\${commands}" -- "\${cur}") )
    return
  fi

  case "\${words[1]}" in
    key)
      COMPREPLY=( \$(compgen -W "show rotate" -- "\${cur}") )
      ;;
    config)
      COMPREPLY=( \$(compgen -W "set get list" -- "\${cur}") )
      ;;
    env)
      COMPREPLY=( \$(compgen -W "set list rm" -- "\${cur}") )
      ;;
    completion)
      COMPREPLY=( \$(compgen -W "bash zsh fish" -- "\${cur}") )
      ;;
    deploy|update)
      COMPREPLY=( \$(compgen -f -- "\${cur}") )
      ;;
  esac
}

complete -F _mcp_deploy_completion mcp-deploy
`.trim()

const ZSH_COMPLETION = `
#compdef mcp-deploy

_mcp_deploy() {
  local -a commands
  commands=(
    'deploy:Deploy an MCP server to Cloudflare Workers'
    'update:Redeploy an MCP server, keeping the existing API key'
    'remove:Delete a deployed MCP server from Cloudflare'
    'list:List all MCP deployments in this directory'
    'status:Check health of a deployed MCP server'
    'logs:Tail live request logs from a deployed MCP server'
    'key:Manage MCP server API keys'
    'init:Scaffold a new MCP server, ready to deploy'
    'config:Manage global mcp-deploy configuration'
    'env:Manage environment variables for a deployment'
    'rollback:Roll back to a previous deployment bundle'
    'doctor:Diagnose your mcp-deploy environment'
    'open:Open the deployment info page in a browser'
    'completion:Print shell completion script'
  )

  _arguments -C \\
    '(-v --version)'{-v,--version}'[Show version]' \\
    '--json[Output machine-readable JSON]' \\
    '--verbose[Show detailed output]' \\
    '1: :->command' \\
    '*: :->args'

  case $state in
    command)
      _describe 'commands' commands
      ;;
    args)
      case $words[2] in
        key)    _values 'subcommand' show rotate ;;
        config) _values 'subcommand' set get list ;;
        env)    _values 'subcommand' set list rm ;;
        completion) _values 'shell' bash zsh fish ;;
        deploy|update) _files ;;
      esac
      ;;
  esac
}

_mcp_deploy
`.trim()

const FISH_COMPLETION = `
# mcp-deploy fish completion

set -l commands deploy update remove list status logs key init config env rollback doctor open completion

complete -c mcp-deploy -f
complete -c mcp-deploy -n "__fish_use_subcommand $commands" -a deploy    -d 'Deploy an MCP server'
complete -c mcp-deploy -n "__fish_use_subcommand $commands" -a update    -d 'Redeploy, keeping API key'
complete -c mcp-deploy -n "__fish_use_subcommand $commands" -a remove    -d 'Delete deployment'
complete -c mcp-deploy -n "__fish_use_subcommand $commands" -a list      -d 'List deployments'
complete -c mcp-deploy -n "__fish_use_subcommand $commands" -a status    -d 'Check health'
complete -c mcp-deploy -n "__fish_use_subcommand $commands" -a logs      -d 'Tail logs'
complete -c mcp-deploy -n "__fish_use_subcommand $commands" -a key       -d 'Manage API keys'
complete -c mcp-deploy -n "__fish_use_subcommand $commands" -a init      -d 'Scaffold new server'
complete -c mcp-deploy -n "__fish_use_subcommand $commands" -a config    -d 'Manage config'
complete -c mcp-deploy -n "__fish_use_subcommand $commands" -a env       -d 'Manage env vars'
complete -c mcp-deploy -n "__fish_use_subcommand $commands" -a rollback  -d 'Roll back deployment'
complete -c mcp-deploy -n "__fish_use_subcommand $commands" -a doctor    -d 'Diagnose environment'
complete -c mcp-deploy -n "__fish_use_subcommand $commands" -a open      -d 'Open info page in browser'
complete -c mcp-deploy -n "__fish_use_subcommand $commands" -a completion -d 'Print completion script'

# key subcommands
complete -c mcp-deploy -n "__fish_seen_subcommand_from key"        -a "show rotate"
# config subcommands
complete -c mcp-deploy -n "__fish_seen_subcommand_from config"     -a "set get list"
# env subcommands
complete -c mcp-deploy -n "__fish_seen_subcommand_from env"        -a "set list rm"
# completion shells
complete -c mcp-deploy -n "__fish_seen_subcommand_from completion" -a "bash zsh fish"

# flags
complete -c mcp-deploy -l json    -d 'Output machine-readable JSON'
complete -c mcp-deploy -l verbose -d 'Show detailed output'
complete -c mcp-deploy -l dry-run -d 'Analyse and bundle only, do not deploy'
complete -c mcp-deploy -l preview -d 'Deploy as an ephemeral preview'
complete -c mcp-deploy -l force   -d 'Skip confirmation prompts'
`.trim()

export function runCompletion(shell: string): void {
  switch (shell) {
    case 'bash':
      process.stdout.write(BASH_COMPLETION + '\n')
      break
    case 'zsh':
      process.stdout.write(ZSH_COMPLETION + '\n')
      break
    case 'fish':
      process.stdout.write(FISH_COMPLETION + '\n')
      break
    default:
      logger.error(`Unknown shell "${shell}" — supported: bash, zsh, fish`)
      process.exit(1)
  }
}
