export {}

declare global {
  interface Window {
    api: {
      getState(): Promise<import('./App').AppState>
      pickFolder(): Promise<string | null>
      addProject(path?: string): Promise<import('./App').AppState>
      removeProject(id: string): Promise<import('./App').AppState>
      setFlags(id: string, flags: string): Promise<import('./App').AppState>
      setScanRoot(): Promise<import('./App').AppState>
      scan(): Promise<import('./App').AppState>
      getBranch(path: string): Promise<string | null>
      createSession(def: { projectId: string; title: string; command?: string }): Promise<{
        id: string
        projectId: string
        title: string
        command: string
      } | null>
      startSession(id: string, cols?: number, rows?: number): Promise<{ id: string; error?: string } | null>
      attachSession(id: string): Promise<string>
      closeSession(id: string): Promise<import('./App').AppState>
      sendInput(id: string, data: string): void
      resize(id: string, cols: number, rows: number): void
      onData(cb: (p: { id: string; data: string }) => void): () => void
      onExit(cb: (p: { id: string; code: number; error?: string }) => void): () => void
    }
  }
}
