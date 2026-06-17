import * as pty from 'node-pty'
import { platform } from 'os'
import { existsSync } from 'fs'
import type { WebContents } from 'electron'

// Bytes of recent output retained per session so a freshly-(re)attached xterm
// (after a renderer reload, or reopening the window on macOS) can replay the
// current screen instead of showing blank.
const MAX_BUFFER = 256_000

interface Session {
  id: string
  pty: pty.IPty
  projectId: string
  cwd: string
}

export interface CreateOpts {
  id: string
  projectId: string
  cwd: string
  command?: string
  cols?: number
  rows?: number
}

export interface CreateResult {
  id: string
  error?: string
}

/**
 * Owns the live PTY processes. PTYs live here in the main process for the whole
 * app lifetime so switching the visible terminal in the renderer — or reloading
 * the renderer entirely — never kills the underlying Claude CLI session.
 */
export class SessionManager {
  private sessions = new Map<string, Session>()
  private buffers = new Map<string, string>()

  constructor(private getWebContents: () => WebContents | null) {}

  create(opts: CreateOpts): CreateResult {
    // Reuse if already running.
    if (this.sessions.has(opts.id)) return { id: opts.id }

    // Validate cwd up front: a persisted project dir may have been moved/deleted.
    if (!existsSync(opts.cwd)) {
      const error = `Folder not found: ${opts.cwd}`
      this.emitExit(opts.id, -1, error)
      return { id: opts.id, error }
    }

    const isWin = platform() === 'win32'
    const shell = isWin
      ? process.env.COMSPEC || 'powershell.exe'
      : process.env.SHELL || '/bin/zsh'
    // Interactive + login shell so the user's PATH, rc files and shell aliases
    // (e.g. `claude` aliased to a wrapper) resolve exactly like a real terminal.
    const args = isWin ? [] : ['-il']

    let term: pty.IPty
    try {
      term = pty.spawn(shell, args, {
        name: 'xterm-256color',
        cols: opts.cols || 80,
        rows: opts.rows || 24,
        cwd: opts.cwd,
        env: { ...process.env, TERM: 'xterm-256color' } as Record<string, string>
      })
    } catch (e: any) {
      const error = `Failed to start shell (${shell}): ${e?.message || e}`
      this.emitExit(opts.id, -1, error)
      return { id: opts.id, error }
    }

    // Fresh buffer for a (re)started session — clears any prior, exited output.
    this.buffers.set(opts.id, '')
    this.sessions.set(opts.id, { id: opts.id, pty: term, projectId: opts.projectId, cwd: opts.cwd })

    term.onData((data) => {
      this.appendBuffer(opts.id, data)
      this.getWebContents()?.send('session:data', { id: opts.id, data })
    })

    term.onExit(({ exitCode }) => {
      // Keep the buffer so the ended screen can still be viewed; drop the PTY.
      this.getWebContents()?.send('session:exit', { id: opts.id, code: exitCode })
      this.sessions.delete(opts.id)
    })

    // Auto-run the launch command (default `claude`). The shell consumes this
    // from its input buffer once its rc files finish loading. We deliberately
    // run it via the shell (not as the PTY's argv) so the shell stays open after
    // `claude` exits.
    if (opts.command && opts.command.trim()) {
      term.write(opts.command.trim() + '\r')
    }

    return { id: opts.id }
  }

  /** Recent output for a session, for replay into a freshly-created xterm. */
  getBuffer(id: string): string {
    return this.buffers.get(id) || ''
  }

  write(id: string, data: string): void {
    this.sessions.get(id)?.pty.write(data)
  }

  resize(id: string, cols: number, rows: number): void {
    const s = this.sessions.get(id)
    if (!s || !cols || !rows) return
    try {
      s.pty.resize(cols, rows)
    } catch {
      /* pty may have just exited */
    }
  }

  /** Fully remove a session (explicit close): kill PTY and drop its buffer. */
  kill(id: string): void {
    const s = this.sessions.get(id)
    if (s) {
      try {
        s.pty.kill()
      } catch {
        /* already dead */
      }
      this.sessions.delete(id)
    }
    this.buffers.delete(id)
  }

  has(id: string): boolean {
    return this.sessions.has(id)
  }

  killAll(): void {
    for (const s of this.sessions.values()) {
      try {
        s.pty.kill()
      } catch {
        /* ignore */
      }
    }
    this.sessions.clear()
  }

  private appendBuffer(id: string, data: string): void {
    let b = (this.buffers.get(id) || '') + data
    if (b.length > MAX_BUFFER) b = b.slice(b.length - MAX_BUFFER)
    this.buffers.set(id, b)
  }

  private emitExit(id: string, code: number, error?: string): void {
    this.getWebContents()?.send('session:exit', { id, code, error })
  }
}
