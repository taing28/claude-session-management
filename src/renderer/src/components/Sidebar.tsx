import type { AppState } from '../App'

interface Props {
  state: AppState
  active: string | null
  onSelectSession: (id: string) => void
  onNewSession: (projectId: string) => void
  onCloseSession: (id: string) => void
  onAddProject: () => void
  onSetScanRoot: () => void
  onRescan: () => void
  onRemoveProject: (id: string) => void
  onEditProject: (id: string) => void
}

export function Sidebar({
  state,
  active,
  onSelectSession,
  onNewSession,
  onCloseSession,
  onAddProject,
  onSetScanRoot,
  onRescan,
  onRemoveProject,
  onEditProject
}: Props) {
  return (
    <div className="sidebar">
      <div className="sidebar-header">
        <span className="title">Projects</span>
        <div className="toolbar">
          <button title="Add a project folder" onClick={onAddProject}>
            + Project
          </button>
          <button title="Choose a folder to auto-scan for git repos" onClick={onSetScanRoot}>
            Scan root…
          </button>
          {state.scanRoot && (
            <button title={`Rescan ${state.scanRoot}`} onClick={onRescan}>
              ⟳
            </button>
          )}
        </div>
        {state.scanRoot && <div className="scan-root muted">scan: {state.scanRoot}</div>}
      </div>

      <div className="project-list">
        {state.projects.length === 0 && (
          <div className="empty muted">No projects yet. Add one above.</div>
        )}

        {state.projects.map((project) => {
          const sessions = state.sessions.filter((s) => s.projectId === project.id)
          const branch = state.branches[project.id]
          return (
            <div key={project.id} className="project">
              <div className="project-row">
                <div className="project-meta" title={project.path}>
                  <div className="project-name">
                    {project.name}
                    {branch && <span className="branch">⎇ {branch}</span>}
                  </div>
                  {project.flags && project.flags.trim() && (
                    <div className="project-flags" title={`claude ${project.flags}`}>
                      claude {project.flags}
                    </div>
                  )}
                </div>
                <div className="project-actions">
                  <button title="Edit Claude flags" onClick={() => onEditProject(project.id)}>
                    ✎
                  </button>
                  <button title="New Claude session" onClick={() => onNewSession(project.id)}>
                    +
                  </button>
                  <button
                    title="Remove project"
                    className="danger"
                    onClick={() => onRemoveProject(project.id)}
                  >
                    ×
                  </button>
                </div>
              </div>

              {sessions.map((session) => {
                const running = !!state.running[session.id]
                return (
                  <div
                    key={session.id}
                    className={`session${active === session.id ? ' active' : ''}`}
                    onClick={() => onSelectSession(session.id)}
                  >
                    <span className={`dot${running ? ' on' : ''}`} />
                    <span className="session-title">{session.title}</span>
                    <button
                      title="Close session"
                      className="close"
                      onClick={(e) => {
                        e.stopPropagation()
                        onCloseSession(session.id)
                      }}
                    >
                      ×
                    </button>
                  </div>
                )
              })}

              {sessions.length === 0 && (
                <div className="no-session muted" onClick={() => onNewSession(project.id)}>
                  + new claude session
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
