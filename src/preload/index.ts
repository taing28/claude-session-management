import { contextBridge, ipcRenderer } from 'electron'

const api = {
  getState: () => ipcRenderer.invoke('app:getState'),
  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),
  addProject: (path?: string) => ipcRenderer.invoke('projects:add', path),
  removeProject: (id: string) => ipcRenderer.invoke('projects:remove', id),
  setFlags: (id: string, flags: string) => ipcRenderer.invoke('projects:setFlags', { id, flags }),
  setScanRoot: () => ipcRenderer.invoke('projects:setScanRoot'),
  scan: () => ipcRenderer.invoke('projects:scan'),
  getBranch: (path: string) => ipcRenderer.invoke('project:branch', path),

  createSession: (def: { projectId: string; title: string; command?: string }) =>
    ipcRenderer.invoke('session:create', def),
  startSession: (id: string, cols?: number, rows?: number) =>
    ipcRenderer.invoke('session:start', { id, cols, rows }),
  attachSession: (id: string): Promise<string> => ipcRenderer.invoke('session:attach', id),
  closeSession: (id: string) => ipcRenderer.invoke('session:close', id),

  sendInput: (id: string, data: string) => ipcRenderer.send('session:input', { id, data }),
  resize: (id: string, cols: number, rows: number) =>
    ipcRenderer.send('session:resize', { id, cols, rows }),

  onData: (cb: (p: { id: string; data: string }) => void) => {
    const listener = (_e: unknown, p: { id: string; data: string }) => cb(p)
    ipcRenderer.on('session:data', listener)
    return () => ipcRenderer.removeListener('session:data', listener)
  },
  onExit: (cb: (p: { id: string; code: number; error?: string }) => void) => {
    const listener = (_e: unknown, p: { id: string; code: number; error?: string }) => cb(p)
    ipcRenderer.on('session:exit', listener)
    return () => ipcRenderer.removeListener('session:exit', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)
