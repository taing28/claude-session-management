import { app } from 'electron'
import { join } from 'path'
import { randomUUID } from 'crypto'
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'fs'
import { execFile } from 'child_process'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)

export interface Project {
  id: string
  name: string
  path: string
  /** Extra flags appended to `claude` when starting a new session here. */
  flags?: string
}

export interface SessionDef {
  id: string
  projectId: string
  title: string
  command: string
}

interface State {
  scanRoot: string | null
  projects: Project[]
  sessions: SessionDef[]
}

/**
 * Persists projects, the scan-root, and session definitions to a JSON file in
 * the app's userData dir. PTYs themselves are NOT persisted (they die with the
 * app); on relaunch sessions appear stopped until selected/restarted.
 */
export class ProjectStore {
  private file = join(app.getPath('userData'), 'state.json')
  private state: State = { scanRoot: null, projects: [], sessions: [] }

  constructor() {
    this.load()
  }

  private load(): void {
    if (!existsSync(this.file)) return
    try {
      const parsed = JSON.parse(readFileSync(this.file, 'utf8'))
      this.state = {
        scanRoot: parsed.scanRoot ?? null,
        projects: Array.isArray(parsed.projects) ? parsed.projects : [],
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : []
      }
    } catch {
      /* corrupt file -> start fresh */
    }
  }

  private save(): void {
    try {
      writeFileSync(this.file, JSON.stringify(this.state, null, 2))
    } catch {
      /* best effort */
    }
  }

  getState(): State {
    return this.state
  }

  setScanRoot(p: string | null): void {
    this.state.scanRoot = p
    this.save()
  }

  addProject(p: Project): void {
    if (this.state.projects.some((x) => x.path === p.path)) return
    this.state.projects.push(p)
    this.save()
  }

  removeProject(id: string): void {
    this.state.projects = this.state.projects.filter((p) => p.id !== id)
    this.state.sessions = this.state.sessions.filter((s) => s.projectId !== id)
    this.save()
  }

  setProjectFlags(id: string, flags: string): void {
    const p = this.state.projects.find((x) => x.id === id)
    if (!p) return
    p.flags = flags
    this.save()
  }

  addSession(s: SessionDef): void {
    this.state.sessions.push(s)
    this.save()
  }

  removeSession(id: string): void {
    this.state.sessions = this.state.sessions.filter((s) => s.id !== id)
    this.save()
  }

  /** Scan the configured root for immediate child dirs that are git repos. */
  scan(): Project[] {
    const root = this.state.scanRoot
    if (!root || !existsSync(root)) return []
    const out: Project[] = []
    let entries: string[] = []
    try {
      entries = readdirSync(root)
    } catch {
      return []
    }
    for (const name of entries) {
      if (name.startsWith('.')) continue
      const full = join(root, name)
      try {
        if (statSync(full).isDirectory() && existsSync(join(full, '.git'))) {
          out.push({ id: randomUUID(), name, path: full })
        }
      } catch {
        /* unreadable entry */
      }
    }
    return out
  }

  /** Current git branch for a project path, or null if not a repo. */
  async branch(path: string): Promise<string | null> {
    try {
      const { stdout } = await execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
        cwd: path,
        timeout: 3000
      })
      const b = stdout.trim()
      return b && b !== 'HEAD' ? b : b === 'HEAD' ? 'detached' : null
    } catch {
      return null
    }
  }
}
