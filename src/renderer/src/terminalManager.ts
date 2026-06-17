import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'

interface Entry {
  term: Terminal
  fit: FitAddon
  el: HTMLDivElement
  ready: boolean // false until the main-process buffer has been replayed
  queue: string[] // live data that arrived during replay, kept in order
  exited: boolean // PTY has exited; next start should clear the screen first
}

/**
 * Holds one xterm.js instance per session for the life of the window. Switching
 * sessions just toggles which element is visible, so each terminal keeps its
 * full scrollback and live state. When an xterm is first created (e.g. after a
 * renderer reload), it replays the main-process output buffer before live data,
 * so a still-running session is never shown blank.
 */
class TerminalManager {
  private entries = new Map<string, Entry>()
  private container: HTMLElement | null = null
  private active: string | null = null
  private unsubs: Array<() => void> = []

  init(container: HTMLElement): void {
    if (this.container) return // already initialised (survives double-mount)
    this.container = container

    this.unsubs.push(
      window.api.onData(({ id, data }) => {
        const e = this.entries.get(id)
        if (!e) return
        // Preserve ordering: while replaying the buffer, hold live data.
        if (e.ready) e.term.write(data)
        else e.queue.push(data)
      })
    )
    this.unsubs.push(
      window.api.onExit(({ id, error }) => {
        const e = this.entries.get(id)
        if (!e) return
        e.exited = true
        const msg = error ? `\r\n\x1b[31m[ ${error} ]\x1b[0m\r\n` : '\r\n\x1b[90m[ session ended ]\x1b[0m\r\n'
        if (e.ready) e.term.write(msg)
        else e.queue.push(msg)
      })
    )
  }

  /** Create the xterm for a session if it doesn't exist yet. Idempotent. */
  ensure(id: string): Entry {
    const existing = this.entries.get(id)
    if (existing) return existing

    const el = document.createElement('div')
    el.className = 'term-instance'
    el.style.display = 'none'
    this.container!.appendChild(el)

    const term = new Terminal({
      fontFamily: 'Menlo, Monaco, "Cascadia Code", monospace',
      fontSize: 13,
      cursorBlink: true,
      scrollback: 10000,
      allowProposedApi: true,
      theme: {
        background: '#1e1e1e',
        foreground: '#d4d4d4',
        cursor: '#d4d4d4'
      }
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(el)
    term.onData((d) => window.api.sendInput(id, d))

    const entry: Entry = { term, fit, el, ready: false, queue: [], exited: false }
    this.entries.set(id, entry)

    // Replay any buffered output from the main process, then drain live data
    // that arrived during the (async) fetch, then go live.
    void this.replay(id, entry)
    return entry
  }

  private async replay(id: string, entry: Entry): Promise<void> {
    try {
      const buffered = await window.api.attachSession(id)
      if (buffered) entry.term.write(buffered)
    } catch {
      /* nothing buffered */
    }
    for (const chunk of entry.queue) entry.term.write(chunk)
    entry.queue.length = 0
    entry.ready = true
  }

  /** Clear a previously-exited terminal so a restart begins on a clean screen. */
  prepareForRestart(id: string): void {
    const e = this.entries.get(id)
    if (e && e.exited) {
      e.term.reset()
      e.exited = false
    }
  }

  /** Make a session's terminal the visible one and fit it to the container. */
  show(id: string): void {
    for (const [sid, e] of this.entries) e.el.style.display = sid === id ? 'block' : 'none'
    this.active = id
    const e = this.entries.get(id)
    if (!e) return
    this.safeFit(e)
    e.term.focus()
    // Re-fit after the browser settles layout for the now-visible element.
    requestAnimationFrame(() => {
      this.safeFit(e)
      e.term.focus()
    })
  }

  getSize(id: string): { cols: number; rows: number } {
    const e = this.entries.get(id)
    return { cols: e?.term.cols || 80, rows: e?.term.rows || 24 }
  }

  fitActive(): void {
    if (!this.active) return
    const e = this.entries.get(this.active)
    if (e) this.safeFit(e)
  }

  dispose(id: string): void {
    const e = this.entries.get(id)
    if (!e) return
    e.term.dispose()
    e.el.remove()
    this.entries.delete(id)
    if (this.active === id) this.active = null
  }

  private safeFit(e: Entry): void {
    if (e.el.style.display === 'none') return
    if (e.el.clientWidth === 0 || e.el.clientHeight === 0) return
    try {
      e.fit.fit()
      if (this.active) window.api.resize(this.active, e.term.cols, e.term.rows)
    } catch {
      /* element not measurable yet */
    }
  }
}

export const terminalManager = new TerminalManager()
