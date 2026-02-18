import Conf from 'conf'
import path from 'path'
import fs from 'fs'

export interface DeploymentRecord {
  name: string
  serverPath: string
  provider: 'cloudflare'
  url: string
  apiKey: string
  accountId: string
  scriptName: string
  deployedAt: string
  lastUpdated: string
}

export interface GlobalConfig {
  cloudflare?: {
    accountId?: string
    apiToken?: string
  }
}

// Global config (~/.config/mcp-deploy) — stores optional credentials
export const globalConfig = new Conf<GlobalConfig>({
  projectName: 'mcp-deploy',
  schema: {
    cloudflare: {
      type: 'object',
      properties: {
        accountId: { type: 'string' },
        apiToken: { type: 'string' },
      },
    },
  },
})

// Per-project state (.mcp-deploy/state.json in cwd)
const STATE_DIR = '.mcp-deploy'
const STATE_FILE = path.join(STATE_DIR, 'state.json')

export interface ProjectState {
  version: number
  deployments: DeploymentRecord[]
}

export function readProjectState(): ProjectState {
  if (!fs.existsSync(STATE_FILE)) return { version: 1, deployments: [] }
  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf-8')
    return JSON.parse(raw) as ProjectState
  } catch {
    throw new Error(
      `Failed to parse .mcp-deploy/state.json — it may be corrupted.\n` +
      `Delete it and redeploy: rm .mcp-deploy/state.json`
    )
  }
}

export function writeProjectState(state: ProjectState): void {
  if (!fs.existsSync(STATE_DIR)) fs.mkdirSync(STATE_DIR, { recursive: true })
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf-8')

  // Write .gitignore to exclude secrets from version control
  const gi = path.join(STATE_DIR, '.gitignore')
  fs.writeFileSync(gi, '# mcp-deploy secrets — do not commit\nstate.json\n')
}

export function upsertDeployment(record: DeploymentRecord): void {
  const state = readProjectState()
  const idx = state.deployments.findIndex(d => d.name === record.name)
  if (idx >= 0) state.deployments[idx] = record
  else state.deployments.push(record)
  writeProjectState(state)
}

export function getDeployment(name: string): DeploymentRecord | undefined {
  return readProjectState().deployments.find(d => d.name === name)
}

export function removeDeployment(name: string): boolean {
  const state = readProjectState()
  const before = state.deployments.length
  state.deployments = state.deployments.filter(d => d.name !== name)
  if (state.deployments.length === before) return false
  writeProjectState(state)
  return true
}

export function getApiKey(name: string): string | undefined {
  return getDeployment(name)?.apiKey
}

/** Resolve a dotted key like "cloudflare.accountId" from global config */
export function getGlobalConfigValue(key: string): string | undefined {
  const [section, field] = key.split('.')
  if (!section || !field) return undefined
  const sec = globalConfig.get(section as keyof GlobalConfig) as Record<string, string> | undefined
  return sec?.[field]
}

export function setGlobalConfigValue(key: string, value: string): void {
  const [section, field] = key.split('.')
  if (!section || !field) throw new Error(`Invalid config key: "${key}" — use format "section.field"`)
  const existing = (globalConfig.get(section as keyof GlobalConfig) ?? {}) as Record<string, string>
  existing[field] = value
  globalConfig.set(section as keyof GlobalConfig, existing as never)
}
