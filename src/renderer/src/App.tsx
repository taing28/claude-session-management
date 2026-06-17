import { useCallback, useEffect, useRef, useState } from 'react'
import { Sidebar } from './components/Sidebar'
import { FlagsEditor } from './components/FlagsEditor'
import { terminalManager } from './terminalManager'

export interface Project {
  id: string
  name: string
  path: string
  flags?: string
}

export interface AppState {
  scanRoot: string | null
  projects: Project[]
  sessions: Array<{ id: string; projectId: string; title: string; command: string }>
  running: Record<string, boolean>
  branches: Record<string, string | null>
}

const EMPTY: AppState = { scanRoot: null, projects: [], sessions: [], running: {}, branches: {} }

export default function App() {
  const [state, setState] = useState<AppState>(EMPTY)
  const [active, setActive] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const refresh = useCallback(async () => {
    const s = await window.api.getState()
    setState(s)
    return s as AppState
  }, [])

  useEffect(() => {
    if (containerRef.current) terminalManager.init(containerRef.current)
    refresh()

    const offExit = window.api.onExit(({ id }) =>
      setState((p) => ({ ...p, running: { ...p.running, [id]: false } }))
    )

    const el = containerRef.current
    const ro = new ResizeObserver(() => terminalManager.fitActive())
    if (el) ro.observe(el)

    return () => {
      offExit()
      ro.disconnect()
    }
  }, [refresh])

  const startIfNeeded = useCallback(
    async (id: string, running: boolean) => {
      terminalManager.ensure(id)
      terminalManager.show(id)
      setActive(id)
      if (!running) {
        terminalManager.prepareForRestart(id)
        const { cols, rows } = terminalManager.getSize(id)
        try {
          const r = await window.api.startSession(id, cols, rows)
          // Only mark running if the PTY actually spawned. On error the main
          // process emits session:exit, which the terminal surfaces.
          if (r && !r.error) {
            setState((p) => ({ ...p, running: { ...p.running, [id]: true } }))
          }
        } catch {
          /* invoke rejected — leave running false */
        }
      }
    },
    []
  )

  const selectSession = useCallback(
    (id: string) => startIfNeeded(id, !!state.running[id]),
    [state.running, startIfNeeded]
  )

  const newSession = useCallback(
    async (projectId: string) => {
      const count = state.sessions.filter((s) => s.projectId === projectId).length
      // No command override → main builds `claude <project flags>`.
      const sd = await window.api.createSession({
        projectId,
        title: `claude ${count + 1}`
      })
      if (!sd) return
      await refresh()
      await startIfNeeded(sd.id, false)
    },
    [state.sessions, refresh, startIfNeeded]
  )

  const closeSession = useCallback(
    async (id: string) => {
      const s = await window.api.closeSession(id)
      terminalManager.dispose(id)
      setState(s)
      setActive((cur) => (cur === id ? null : cur))
    },
    []
  )

  const addProject = useCallback(async () => setState(await window.api.addProject()), [])
  const setScanRoot = useCallback(async () => setState(await window.api.setScanRoot()), [])
  const rescan = useCallback(async () => setState(await window.api.scan()), [])
  const removeProject = useCallback(async (id: string) => setState(await window.api.removeProject(id)), [])

  const saveFlags = useCallback(async (id: string, flags: string) => {
    setState(await window.api.setFlags(id, flags))
    setEditing(null)
  }, [])

  const editingProject = state.projects.find((p) => p.id === editing) || null

  const activeSession = state.sessions.find((s) => s.id === active)
  const activeProject = activeSession && state.projects.find((p) => p.id === activeSession.projectId)

  return (
    <div className="app">
      <Sidebar
        state={state}
        active={active}
        onSelectSession={selectSession}
        onNewSession={newSession}
        onCloseSession={closeSession}
        onAddProject={addProject}
        onSetScanRoot={setScanRoot}
        onRescan={rescan}
        onRemoveProject={removeProject}
        onEditProject={setEditing}
      />
      <div className="main">
        <div className="main-header">
          {activeSession ? (
            <span>
              <strong>{activeProject?.name}</strong>
              {activeProject && <span className="muted"> — {activeProject.path}</span>}
              <span className="sep">/</span>
              {activeSession.title}
            </span>
          ) : (
            <span className="muted">Select or create a session</span>
          )}
        </div>
        <div className="terminal-host" ref={containerRef}>
          {!active && (
            <div className="placeholder">
              <h2>Claude Session Manager</h2>
              <p>Add a project (or set a scan root) on the left, then create a Claude session.</p>
              <p className="muted">Terminals stay alive when you switch — no tab juggling.</p>
            </div>
          )}
        </div>
      </div>

      {editingProject && (
        <FlagsEditor project={editingProject} onSave={saveFlags} onClose={() => setEditing(null)} />
      )}
    </div>
  )
}
