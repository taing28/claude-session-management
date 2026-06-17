import { app, BrowserWindow, ipcMain, dialog, session } from 'electron'
import { join, basename } from 'path'
import { randomUUID } from 'crypto'
import { SessionManager } from './sessions'
import { ProjectStore } from './projects'

let win: BrowserWindow | null = null
let store: ProjectStore
let sessions: SessionManager

/** Build the launch command for a session from a project's saved flags. */
function claudeCommand(flags?: string): string {
  const f = (flags || '').trim()
  return f ? `claude ${f}` : 'claude'
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 860,
    minHeight: 520,
    title: 'Claude Session Manager',
    backgroundColor: '#1e1e1e',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // The preload only uses contextBridge/ipcRenderer (no Node built-ins), so
      // the renderer can stay fully sandboxed.
      sandbox: true
    }
  })

  win.on('closed', () => {
    win = null
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  store = new ProjectStore()
  // Return null (not a destroyed webContents) so the ?.send guards no-op safely
  // during teardown / dev HMR reloads while PTYs keep streaming.
  sessions = new SessionManager(() =>
    win && !win.isDestroyed() && !win.webContents.isDestroyed() ? win.webContents : null
  )

  // Defense-in-depth: in production (loadFile) layer a strict CSP on top of the
  // meta tag. Skipped in dev so Vite/React Fast Refresh (inline preamble + ws
  // HMR) keeps working.
  if (!process.env.ELECTRON_RENDERER_URL) {
    session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
      cb({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'"
          ]
        }
      })
    })
  }

  registerIpc()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  // Do NOT kill PTYs here. On macOS the app stays alive after the window closes;
  // keeping the PTYs (and their buffers) means reopening the window replays the
  // still-running Claude sessions. Final cleanup happens in before-quit.
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => sessions?.killAll())

function runningStatus(): Record<string, boolean> {
  const map: Record<string, boolean> = {}
  for (const s of store.getState().sessions) map[s.id] = sessions.has(s.id)
  return map
}

async function stateWithMeta() {
  const state = store.getState()
  const branches: Record<string, string | null> = {}
  await Promise.all(
    state.projects.map(async (p) => {
      branches[p.id] = await store.branch(p.path)
    })
  )
  return { ...state, running: runningStatus(), branches }
}

function registerIpc(): void {
  ipcMain.handle('app:getState', () => stateWithMeta())

  ipcMain.handle('dialog:pickFolder', async () => {
    if (!win) return null
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] })
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
  })

  ipcMain.handle('projects:add', async (_e, path?: string) => {
    let p = path
    if (!p) {
      if (!win) return stateWithMeta()
      const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] })
      if (r.canceled || !r.filePaths[0]) return stateWithMeta()
      p = r.filePaths[0]
    }
    store.addProject({ id: randomUUID(), name: basename(p), path: p })
    return stateWithMeta()
  })

  ipcMain.handle('projects:remove', (_e, id: string) => {
    for (const s of store.getState().sessions.filter((s) => s.projectId === id)) sessions.kill(s.id)
    store.removeProject(id)
    return stateWithMeta()
  })

  ipcMain.handle('projects:setFlags', (_e, { id, flags }: { id: string; flags: string }) => {
    store.setProjectFlags(id, flags)
    return stateWithMeta()
  })

  ipcMain.handle('projects:setScanRoot', async () => {
    if (!win) return stateWithMeta()
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] })
    if (r.canceled || !r.filePaths[0]) return stateWithMeta()
    store.setScanRoot(r.filePaths[0])
    for (const p of store.scan()) store.addProject(p)
    return stateWithMeta()
  })

  ipcMain.handle('projects:scan', () => {
    for (const p of store.scan()) store.addProject(p)
    return stateWithMeta()
  })

  ipcMain.handle('project:branch', (_e, path: string) => store.branch(path))

  // Create a brand-new session DEFINITION only. The renderer attaches its xterm
  // first and then calls session:start, so no early PTY output is ever lost.
  ipcMain.handle('session:create', (_e, def: { projectId: string; title: string; command?: string }) => {
    const project = store.getState().projects.find((p) => p.id === def.projectId)
    if (!project) return null
    const sd = {
      id: randomUUID(),
      projectId: def.projectId,
      title: def.title || 'claude',
      // Snapshot the project's flags into this session's command, so later edits
      // to project flags only affect newly-created sessions.
      command: def.command ?? claudeCommand(project.flags)
    }
    store.addSession(sd)
    return sd
  })

  // Spawn (or report already-running) the PTY for an existing session def.
  ipcMain.handle('session:start', (_e, { id, cols, rows }: { id: string; cols?: number; rows?: number }) => {
    if (sessions.has(id)) return { id, already: true }
    const sd = store.getState().sessions.find((s) => s.id === id)
    if (!sd) return { id, error: 'Session no longer exists' }
    const project = store.getState().projects.find((p) => p.id === sd.projectId)
    if (!project) return { id, error: 'Project no longer exists' }
    return sessions.create({ id, projectId: sd.projectId, cwd: project.path, command: sd.command, cols, rows })
  })

  // Return the buffered output so a freshly-created xterm can replay the current
  // screen before live data resumes (renderer reload / window reopen).
  ipcMain.handle('session:attach', (_e, id: string) => sessions.getBuffer(id))

  ipcMain.handle('session:close', (_e, id: string) => {
    sessions.kill(id)
    store.removeSession(id)
    return stateWithMeta()
  })

  ipcMain.on('session:input', (_e, { id, data }: { id: string; data: string }) => sessions.write(id, data))
  ipcMain.on('session:resize', (_e, { id, cols, rows }: { id: string; cols: number; rows: number }) =>
    sessions.resize(id, cols, rows)
  )
}
