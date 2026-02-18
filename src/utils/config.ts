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

// Global config (~/.config/mcp-deploy)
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
  deployments: DeploymentRecord[]
}

export function readProjectState(): ProjectState {
  if (!fs.existsSync(STATE_FILE)) return { deployments: [] }
  return JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8')) as ProjectState
}

export function writeProjectState(state: ProjectState): void {
  if (!fs.existsSync(STATE_DIR)) fs.mkdirSync(STATE_DIR, { recursive: true })
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf-8')

  // Write .gitignore inside .mcp-deploy to exclude secrets
  const gi = path.join(STATE_DIR, '.gitignore')
  if (!fs.existsSync(gi)) fs.writeFileSync(gi, 'state.json\n')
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
